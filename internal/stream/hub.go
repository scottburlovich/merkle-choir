package stream

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const (
	clientBuffer = 4
	writeTimeout = 5 * time.Second
	pingInterval = 30 * time.Second
	pingTimeout  = 10 * time.Second
)

var errRefused = errors.New("refused")

type client struct {
	send   chan []byte
	ctx    context.Context
	cancel context.CancelFunc
	conn   *websocket.Conn
	ip     string
}

// Hub fans out marshalled events. Broadcast never blocks and never does network I/O
// under the lock: a client whose buffer is full is cancelled and drops itself.
type Hub struct {
	maxClients, maxPerIP int
	origins              []string

	mu      sync.Mutex
	clients map[*client]struct{}
	perIP   map[string]int
	closed  bool
	wg      sync.WaitGroup
}

// NewHub: maxPerIP 0 means unlimited; empty origins means same-origin only.
func NewHub(maxClients, maxPerIP int, origins []string) *Hub {
	return &Hub{maxClients: maxClients, maxPerIP: maxPerIP, origins: origins,
		clients: map[*client]struct{}{}, perIP: map[string]int{}}
}

func (h *Hub) register(ip string) (*client, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || len(h.clients) >= h.maxClients || (h.maxPerIP > 0 && h.perIP[ip] >= h.maxPerIP) {
		return nil, errRefused
	}
	ctx, cancel := context.WithCancel(context.Background())
	c := &client{send: make(chan []byte, clientBuffer), ctx: ctx, cancel: cancel, ip: ip}
	h.clients[c] = struct{}{}
	h.perIP[ip]++
	h.wg.Add(1) // never races Wait: Shutdown sets closed under mu first
	return c, nil
}

func (h *Hub) unregister(c *client) {
	h.mu.Lock()
	if _, ok := h.clients[c]; ok {
		delete(h.clients, c)
		if h.perIP[c.ip]--; h.perIP[c.ip] <= 0 {
			delete(h.perIP, c.ip)
		}
		h.wg.Done()
	}
	h.mu.Unlock()
	c.cancel()
}

// Broadcast hands msg to every client without blocking; msg must not be modified afterwards.
func (h *Hub) Broadcast(msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		select {
		case c.send <- msg:
		default:
			c.cancel() // slow client: its writer loop exits and closes the connection
		}
	}
}

// Counts reports the number of clients and of distinct IPs holding slots.
func (h *Hub) Counts() (clients, ips int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients), len(h.perIP)
}

// ServeHTTP upgrades to a WebSocket. Refusals are a plain 503 before any WebSocket I/O.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	c, err := h.register(ip)
	if err != nil {
		http.Error(w, "too many connections", http.StatusServiceUnavailable)
		return
	}
	defer h.unregister(c)
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: h.origins})
	if err != nil {
		return // Accept has already written the response (403 on a bad origin)
	}
	h.mu.Lock()
	c.conn = conn // read by Shutdown under mu
	h.mu.Unlock()
	// We never read. CloseRead handles control frames and reports peer close; it gets its
	// own context because cancelling it would drop the connection without a close frame.
	peer := conn.CloseRead(context.Background())
	ctx := c.ctx
	ping := time.NewTicker(pingInterval)
	defer ping.Stop()
	for {
		select {
		case <-peer.Done():
			conn.CloseNow()
			return
		case <-ctx.Done():
			h.closeConn(c)
			return
		case msg := <-c.send:
			wctx, cancel := context.WithTimeout(context.Background(), writeTimeout) // not c.ctx: cancelling a write drops the connection
			err := conn.Write(wctx, websocket.MessageText, msg)
			cancel()
			if err != nil {
				h.closeConn(c)
				return
			}
		case <-ping.C:
			pctx, cancel := context.WithTimeout(context.Background(), pingTimeout)
			err := conn.Ping(pctx)
			cancel()
			if err != nil {
				h.closeConn(c)
				return
			}
		}
	}
}

// closeConn: a clean close handshake when the server is shutting down, otherwise
// (slow, dead or departed client) close immediately.
func (h *Hub) closeConn(c *client) {
	h.mu.Lock()
	closing := h.closed
	h.mu.Unlock()
	if closing {
		// Close waits for the peer's reply up to its own 5 s limit; Shutdown's CloseNow bounds us.
		c.conn.Close(websocket.StatusGoingAway, "server shutting down")
		return
	}
	c.conn.CloseNow()
}

// Shutdown refuses new clients, cancels every client and waits for them until ctx expires,
// then force-closes whatever remains.
func (h *Hub) Shutdown(ctx context.Context) {
	h.mu.Lock()
	h.closed = true
	for c := range h.clients {
		c.cancel()
	}
	h.mu.Unlock()

	done := make(chan struct{})
	go func() { h.wg.Wait(); close(done) }()
	select {
	case <-done:
		return
	case <-ctx.Done():
	}
	h.mu.Lock()
	var rest []*websocket.Conn
	for c := range h.clients {
		if c.conn != nil {
			rest = append(rest, c.conn)
		}
	}
	h.mu.Unlock()
	for _, conn := range rest {
		conn.CloseNow()
	}
	select {
	case <-done:
	case <-time.After(time.Second):
		log.Printf("hub: %d clients still unregistering after shutdown deadline", len(rest))
	}
}
