// Places static sparks for the visual-direction mock. Styles set from JS are allowed by the CSP.
const sparks = [
  ['bakery-harbor.example', 'letsencrypt', 18, 78, 0.95], ['lantern.example.com', 'google', 44, 70, 0.8],
  ['orchard-meadow.test', 'letsencrypt', 63, 62, 0.85], ['*.atlas-quill.example.net', 'sectigo', 30, 55, 0.7],
  ['ember.example.org', 'digicert', 72, 47, 0.6], ['willow-copper.example', 'letsencrypt', 12, 40, 0.55],
  ['tide.test', 'other', 55, 33, 0.45], ['juniper-garnet.example', 'letsencrypt', 38, 26, 0.35],
  ['sparrow.example.com', 'google', 80, 22, 0.3], ['cedar-violet.example', 'letsencrypt', 22, 15, 0.2],
  ['summit-fable.example.net', 'letsencrypt', 60, 10, 0.12],
];
const field = document.getElementById('field');
for (const [d, ca, x, y, o] of sparks) {
  const s = document.createElement('span');
  s.className = `spark ca-${ca}`;
  s.textContent = d;
  Object.assign(s.style, { left: `${x}vw`, top: `${y}vh`, opacity: o });
  field.append(s);
}
const sus = document.createElement('span');
sus.className = 'spark sus';
sus.textContent = 'acmebank-verify.test';
Object.assign(sus.style, { left: '46vw', top: '52vh' });
field.append(sus);
Object.assign(document.getElementById('why').style, { left: 'calc(46vw + 4px)', top: 'calc(52vh + 22px)' });
