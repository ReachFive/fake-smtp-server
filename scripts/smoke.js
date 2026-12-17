#!/usr/bin/env node
// Starts the server from a package directory, drives it over SMTP and HTTP, and exits non-zero on any failure.
// Usage: node scripts/smoke.js [packageDir]   (default: the repository root)
// SMOKE_SMTP_PORT and SMOKE_HTTP_PORT override the ports (default 2525 and 2580).
const path = require('path');
const { spawn } = require('child_process');

const pkgDir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SMTP = Number(process.env.SMOKE_SMTP_PORT || 2525);
const HTTP = Number(process.env.SMOKE_HTTP_PORT || 2580);
const BASE = `http://127.0.0.1:${HTTP}`;
// nodemailer comes with mailparser; resolve it from the package so an installed tarball uses its own copy.
const nodemailer = require(require.resolve('nodemailer', { paths: [pkgDir] }));

let failures = 0;
// Server output, printed only when a check fails.
let serverLog = '';

function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures++;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function startServer(args) {
  const child = spawn(process.execPath, [path.join(pkgDir, 'index.js'), '-s', SMTP, '-h', HTTP, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverLog += `--- index.js ${args.join(' ')}\n`;
  child.stdout.on('data', chunk => (serverLog += chunk));
  child.stderr.on('data', chunk => (serverLog += chunk));
  return child;
}

async function stopServer(child) {
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill();
  await exited;
}

async function waitForHttp(headers = {}) {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${BASE}/`, { headers });
      return;
    } catch {
      await sleep(100);
    }
  }
  throw new Error(`server did not answer on ${BASE}`);
}

function send(mail, auth) {
  const transport = nodemailer.createTransport({ host: '127.0.0.1', port: SMTP, secure: false, ignoreTLS: true, auth });
  return transport.sendMail(mail);
}

async function listEmails(query = '', headers = {}) {
  const res = await fetch(`${BASE}/api/emails${query}`, { headers });
  return res.status === 200 ? res.json() : res.status;
}

async function defaultOptions() {
  const server = startServer(['--headers']);
  try {
    await waitForHttp();

    const page = await fetch(`${BASE}/`);
    const html = await page.text();
    check('UI index.html served', page.status === 200 && html.includes('id="root"'), `status ${page.status}`);
    const script = html.match(/src="\.?\/?(assets\/[^"]+\.js)"/);
    const asset = script && (await fetch(`${BASE}/${script[1]}`));
    check('UI script served', Boolean(asset) && asset.status === 200, script ? script[1] : 'no script tag');

    await send({ from: 'alice@example.com', to: 'bob@example.com', subject: 'Plain', text: 'hello' });
    await send(
      {
        from: 'carol@example.com',
        to: 'dave@example.com',
        subject: 'Rich',
        html: '<b>hi</b>',
        attachments: [{ filename: 'a.txt', content: 'attached' }],
      },
      { user: 'user', pass: 'pass' },
    );
    check('SMTP send without and with AUTH', true);

    const all = await listEmails();
    check('GET /api/emails lists newest first', all.length === 2 && all[0].subject === 'Rich', `${all.length} mails`);
    check('HTML body parsed', String(all[0].html).includes('<b>hi</b>'));
    check('attachment parsed', all[0].attachments?.[0]?.filename === 'a.txt');
    check('--headers adds headers', Boolean(all[0].headers?.subject));
    check('filter to', (await listEmails('?to=bob@example.com')).length === 1);
    check('filter from', (await listEmails('?from=carol@example.com')).length === 1);
    check('filter since', (await listEmails('?since=2999-01-01')).length === 0);
    check('filter until', (await listEmails('?until=2999-01-01')).length === 2);

    const del = await fetch(`${BASE}/api/emails`, { method: 'DELETE' });
    check('DELETE /api/emails empties the list', del.status === 200 && (await listEmails()).length === 0);
  } finally {
    await stopServer(server);
  }
}

async function restrictedOptions() {
  const server = startServer(['--auth', 'admin:secret', '--whitelist', 'ok@example.com', '--max', '1']);
  const auth = { Authorization: `Basic ${Buffer.from('admin:secret').toString('base64')}` };
  try {
    await waitForHttp(auth);
    check('--auth refuses anonymous requests', (await listEmails()) === 401);

    let refused = false;
    try {
      await send({ from: 'other@example.com', to: 'x@example.com', subject: 'x', text: 'x' });
    } catch {
      refused = true;
    }
    check('--whitelist refuses other senders', refused);

    await send({ from: 'ok@example.com', to: 'x@example.com', subject: 'one', text: '1' });
    await send({ from: 'ok@example.com', to: 'x@example.com', subject: 'two', text: '2' });
    const kept = await listEmails('', auth);
    check('--max keeps the newest mails', kept.length === 1 && kept[0].subject === 'two');
    check('headers omitted by default', kept[0].headers === undefined);
  } finally {
    await stopServer(server);
  }
}

async function invalidAuth() {
  const server = startServer(['--auth', 'missing-colon']);
  const code = await new Promise(resolve => server.once('exit', resolve));
  check('malformed --auth exits non-zero', code !== 0, `exit ${code}`);
}

(async () => {
  console.log(`Smoke test of ${pkgDir}`);
  await defaultOptions();
  await restrictedOptions();
  await invalidAuth();
  if (failures) {
    console.error(`${failures} check(s) failed. Server output:\n${serverLog}`);
    process.exit(1);
  }
})().catch(err => {
  console.error(err, `\nServer output:\n${serverLog}`);
  process.exit(1);
});
