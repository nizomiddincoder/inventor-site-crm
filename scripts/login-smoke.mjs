/* Login smoke test: 9 scenarios through the Next.js proxy (same as the browser). */
const base = process.env.BASE_URL || 'http://localhost:3000';

async function login(label, email, password) {
  try {
    const res = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, remember: false }),
    });
    const ct = res.headers.get('content-type') || '';
    let body;
    try {
      body = await res.json();
    } catch {
      body = { raw: (await res.text()).slice(0, 80) };
    }
    const role = body && body.data && body.data.user && body.data.user.role;
    const perms = body && body.data && body.data.user ? body.data.user.permissions : undefined;
    const token = body && body.data && body.data.accessToken ? 'yes' : 'no';
    const msg =
      (body && body.message) ||
      (body && body.success ? 'OK' : (body && body.errors && body.errors[0] && body.errors[0].message) || JSON.stringify(body).slice(0, 80));
    console.log(
      label.padEnd(26),
      'status:', String(res.status).padEnd(4),
      'json:', String(ct.includes('json')).padEnd(6),
      'role:', String(role || '-').padEnd(12),
      'token:', token.padEnd(4),
      'perms:', String((perms && perms.length) || '-').padEnd(3),
      '|', msg
    );
  } catch (err) {
    console.log(label.padEnd(26), 'FETCH FAILED:', err.message);
  }
}

(async () => {
  console.log('=== 9 LOGIN SCENARIOS via', base, '===');
  await login('1 admin correct', 'admin@demo.uz', 'Demo1234!');
  await login('2 manager correct', 'manager@demo.uz', 'Demo1234!');
  await login('3 teacher correct', 'teacher@demo.uz', 'Demo1234!');
  await login('4 operator correct', 'operator@demo.uz', 'Demo1234!');
  await login('5 wrong password', 'admin@demo.uz', 'WrongPass1');
  await login('6 unknown email', 'ghost@nowhere.uz', 'Demo1234!');
  await login('7 empty email', '', 'Demo1234!');
  await login('8 empty password', 'admin@demo.uz', '');
  await login('9 super admin (bonus)', 'super@educrm.uz', 'Super1234!');
  console.log('=== DONE ===');
})();
