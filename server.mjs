import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHmac, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {ticketQr} from './qr.mjs';
import {addDomainMember, auditDirectory, leadDomain, registerSocietyRoutes, seedSociety} from './society.mjs';
import {applyMigrations} from './migrations.mjs';
import {registerEngagementRoutes} from './engagement.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === 'production';
const demo = !production && process.env.DEMO !== '0';
const jwtSecret = process.env.JWT_SECRET || (production ? '' : randomBytes(32));
if (!jwtSecret || (production && jwtSecret.length < 32)) throw new Error('Set JWT_SECRET to at least 32 characters.');
const path = process.env.DATABASE_PATH || join(root, 'data', demo ? 'demo.sqlite' : 'kaews.sqlite');
if (path !== ':memory:') mkdirSync(dirname(resolve(path)), {recursive: true});
const db = new DatabaseSync(path);
db.exec(readFileSync(join(root, 'schema.sql'), 'utf8'));
const run = (sql, ...args) => db.prepare(sql).run(...args);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const epoch = () => Math.floor(Date.now() / 1000);
const team = (user) => !!user && (user.role === 'core' || user.role === 'admin');
const eventEditor = (user) => user?.role === 'admin' && ['president', 'vice-president'].includes(user.office);
const mailReady = !demo && !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
const demoPassword = 'Chronicle-demo-24';
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const outbox = 'INSERT OR IGNORE INTO outbox(recipient,subject,body,dedupe) VALUES(?,?,?,?)';

function hash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

function matches(password, stored) {
  const actual = hash(password, stored.split(':')[0]);
  return timingSafeEqual(Buffer.from(actual), Buffer.from(stored));
}

function transaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrateLeadership() {
  transaction(() => {
    if (!all('PRAGMA table_info(users)').some(column => column.name === 'office')) {
      db.exec("ALTER TABLE users ADD COLUMN office TEXT CHECK(office IN ('president','vice-president'))");
      run("UPDATE users SET office='president' WHERE id=(SELECT min(id) FROM users WHERE role='admin')");
      if (demo) run("UPDATE users SET office='vice-president' WHERE email='core@kaews.test' AND office IS NULL");
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_office ON users(office)');
  });
}

function addUser(name, email, password, role, office = null) {
  return Number(run('INSERT INTO users(name,email,password,role,office) VALUES(?,?,?,?,?)',
    name, email, hash(password), role, office).lastInsertRowid);
}

function seed() {
  if (demo && !one('SELECT id FROM users LIMIT 1')) transaction(() => {
    addUser('Ananya Rao', 'admin@kaews.test', demoPassword, 'admin', 'president');
    addUser('Dev Sharma', 'core@kaews.test', demoPassword, 'admin', 'vice-president');
    const volunteer = addUser('Mira Das', 'volunteer@kaews.test', demoPassword, 'volunteer');
    const date = (days, hour) => {
      const dt = new Date();
      dt.setUTCDate(dt.getUTCDate() + days);
      dt.setUTCHours(hour, 30, 0, 0);
      return dt.toISOString();
    };
    const records = [
      ['Weekend Feeding Drive', 'Pack and distribute food along the campus feeding route. Meet the crew at the main gate.', 'Main Campus Gate', date(2, 3), 2, 18, 'Food Drive'],
      ['Winter Blanket Collection', 'Help sort and pack clean blankets for the shelter. Bring donations to the collection table.', 'Student Activity Centre', date(7, 10), 2, 12, 'Donation Drive'],
      ['Paws & People Orientation', 'Meet the team and learn about feeding routes, reporting, and event shifts.', 'Seminar Hall B', date(12, 8), 1.5, 24, 'Volunteer Training'],
      ['Campus Water Bowl Round', 'Refilled water stations across the east campus.', 'East Campus', date(-7, 9), 2, 16, 'Food Drive']
    ];
    const insertEvent = 'INSERT INTO events(title,description,location,starts_at,hours,slots,category,status) VALUES(?,?,?,?,?,?,?,?)';
    records.forEach((event,index) => run(insertEvent,...event,index === 3 ? 'completed' : 'upcoming'));
    run('INSERT INTO registrations(event_id,user_id,ticket,checked_in_at) VALUES(4,?,?,?)',
      volunteer, randomBytes(8).toString('base64url'), date(-7, 9));
    run('INSERT INTO tasks(title,description,due_at,assignee) VALUES(?,?,?,?)',
      'Confirm the feeding route', 'Check that the east gate feeding point is accessible and share notes with the core team.', date(2, 2), volunteer);
    run('INSERT INTO reports(title,description,location,kind,status,author) VALUES(?,?,?,?,?,?)',
      'East campus food round', 'The team refilled the feeding stations by the library.', 'East Campus', 'drive', 'completed', volunteer);
    run('INSERT INTO notices(title,body) VALUES(?,?)', 'Winter supplies wanted',
      'The winter collection is open. Bring clean blankets and towels to the Student Activity Centre during the collection drive.');
    run('INSERT INTO notices(title,body) VALUES(?,?)', 'Welcome to the Chronicle',
      'Use the events calendar to choose a shift. Your event ticket will be available as a QR code after registration.');
  });
  if (!demo && !one("SELECT id FROM users WHERE role='admin'")) {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!emailPattern.test(email || '') || (password || '').length < 12) {
      throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters to create the first admin.');
    }
    const president = one("SELECT id FROM users WHERE office='president'");
    addUser(process.env.ADMIN_NAME || 'KAEWS Lead', email, password, 'admin', president ? null : 'president');
  }
}
migrateLeadership();
applyMigrations(db,join(root,'migrations'),transaction);
seed();
seedSociety({run,one,transaction,demo});

async function deliverMail() {
  if (!mailReady) return;
  for (const mail of all("SELECT * FROM outbox WHERE sent_at IS NULL AND next_attempt<=? AND dedupe LIKE 'notice:%' ORDER BY id LIMIT 15", epoch())) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `kaews-${mail.id}-${mail.dedupe}`
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({from: process.env.MAIL_FROM, to: [mail.recipient], subject: mail.subject, text: mail.body})
      });
      if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
      run("UPDATE outbox SET sent_at=datetime('now') WHERE id=?", mail.id);
    } catch (error) {
      console.error(error.message);
      run('UPDATE outbox SET attempts=attempts+1,next_attempt=? WHERE id=?',
        epoch() + Math.min(3600, 60 * 2 ** Math.min(mail.attempts, 6)), mail.id);
    }
  }
}
let sending = false;
if (mailReady) setInterval(async () => {
  if (sending) return;
  sending = true;
  try { await deliverMail(); } catch (error) { console.error(error.message); }
  finally { sending = false; }
}, 60000).unref();

function error(status, message) {
  throw Object.assign(new Error(message), {status});
}

function field(input, name, min = 1, max = 200) {
  const value = typeof input[name] === 'string' ? input[name].trim() : '';
  if (value.length < min || value.length > max) error(400, `${name} must be ${min}–${max} characters.`);
  return value;
}

function validEmail(input) {
  const email = field(input, 'email', 3, 254).toLowerCase();
  if (!emailPattern.test(email)) error(400, 'Enter a valid email address.');
  return email;
}

function passwordField(input) {
  if (typeof input.password !== 'string' || input.password.length < 10 || input.password.length > 128) {
    error(400, 'Use a password with 10–128 characters.');
  }
  return input.password;
}

function choice(input, name, allowed) {
  if (!allowed.includes(input[name])) error(400, `Choose a valid ${name}.`);
  return input[name];
}

function numeric(input, name, min, max, integer = false) {
  const value = Number(input[name]);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    error(400, `${name} must be between ${min} and ${max}.`);
  }
  return value;
}

function optionalCount(input,name) {
  if (input[name]===null || input[name]==='') return null;
  if (typeof input[name]!=='number' && (typeof input[name]!=='string' || !/^\d+$/.test(input[name]))) {
    error(400,`${name} must be a whole number or blank.`);
  }
  return numeric(input,name,0,1_000_000,true);
}

function dateField(input, name) {
  const value = field(input, name, 20, 35);
  const date = new Date(value);
  if (!/^\d{4}-\d\d-\d\dT/.test(value) || !Number.isFinite(date.getTime()) || date <= new Date()) {
    error(400, 'Choose a date and time in the future.');
  }
  return date.toISOString();
}

async function readBytes(request,limit) {
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    error(413,'The upload is too large.');
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    bytes += chunk.length;
    if (bytes > limit) {
      request.resume();
      error(413, 'The upload is too large.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function body(request, limit = 16000) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) error(415, 'Use application/json.');
  const bytes = await readBytes(request,limit);
  try {
    const parsed = JSON.parse(bytes.toString());
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error();
    return parsed;
  } catch { error(400, 'Send a JSON object.'); }
}

const signature = (value) => createHmac('sha256', jwtSecret).update(value).digest('base64url');
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const cookie = (value, age) => `kaews=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${production ? '; Secure' : ''}`;

function createSession(user, res) {
  const sid = randomBytes(24).toString('base64url');
  const ttl = 60 * 60 * 24 * 7;
  const exp = epoch() + ttl;
  run('DELETE FROM sessions WHERE expires<=?', epoch());
  run('INSERT INTO sessions VALUES(?,?,?)', sid, user.id, exp);
  const unsigned = b64({alg: 'HS256', typ: 'JWT'}) + '.' + b64({sid, sub: user.id, exp});
  res.setHeader('Set-Cookie', cookie(unsigned + '.' + signature(unsigned), ttl));
}

function session(request) {
  const token = (request.headers.cookie || '').match(/(?:^|; *)kaews=([\w.-]+)/)?.[1];
  if (!token) return null;
  const [head, payload, sig, extra] = token.split('.');
  if (!head || !payload || !sig || extra) return null;
  const expected = signature(head + '.' + payload);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp <= epoch()) return null;
    return one(`SELECT u.id,u.name,u.email,u.role,u.office,s.id AS sid FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.id=? AND s.user_id=? AND s.expires>?`, data.sid, data.sub, epoch()) || null;
  } catch { return null; }
}

function publicUser(user) {
  if (!user) return null;
  const {id, name, email, role, office = null} = user;
  return {id, name, email, role, office};
}

function requireUser(user) {
  if (!user) error(401, 'Sign in to continue.');
}

function requireTeam(user) {
  requireUser(user);
  if (!team(user)) error(403, 'This action is for core members and admins.');
}

function requireEventEditor(user) {
  requireUser(user);
  const current = one('SELECT role,office FROM users WHERE id=?', user.id);
  if (!eventEditor(current)) error(403, 'Event changes require the President or Vice President office and the Admin role.');
}

function eventFields(input, current) {
  const category = input.category === undefined ? current?.category || 'Society event' : field(input, 'category', 1, 60);
  const hours = input.hours === undefined ? current?.hours || 1 : numeric(input, 'hours', 0.25, 24);
  return [
    field(input, 'title'), field(input, 'description', 1, 3000), field(input, 'location'),
    dateField(input, 'starts_at'), hours, numeric(input, 'slots', 1, 1000, true), category
  ];
}

function throttle(request) {
  const key = request.socket.remoteAddress;
  if (attempts.size > 1000) {
    for (const [ip, data] of attempts) if (data.until <= epoch()) attempts.delete(ip);
  }
  let data = attempts.get(key);
  if (!data || data.until <= epoch()) {
    data = {count: 0, until: epoch() + 300};
    attempts.set(key, data);
  }
  if (++data.count > 60) error(429, 'Try again in a few minutes.');
}
const attempts = new Map();
const dummy = hash(randomBytes(24).toString('hex'));

function imageData(value) {
  if (!value) return [null, null];
  if (typeof value !== 'string') error(400, 'Choose a JPEG, PNG, or WebP photo.');
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i.exec(value);
  if (!match) error(400, 'Choose a JPEG, PNG, or WebP photo.');
  const image = Buffer.from(match[2], 'base64');
  const mime = match[1].toLowerCase();
  const detected = image.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg'
    : image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
    : image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : '';
  if (mime !== detected || image.length > 3_000_000) error(400, 'Choose a valid photo under 3 MB.');
  return [image, mime];
}

const routes = [];
function route(method, pattern, handler) {
  routes.push({method, pattern: new RegExp('^/api' + pattern + '$'), handler});
}
registerSocietyRoutes({route,run,one,all,transaction,body,readBytes,field,choice,imageData,validEmail,error,
  requireUser,requireEventEditor,optionalCount});
registerEngagementRoutes({route,run,one,all,transaction,body,field,choice,error,requireUser,team,
  queueNotice:(email,id,title,content)=>run(outbox,email,title,content,`notice:${id}:${email}`)});
route('GET', '/session', ({user}) => ({user: publicUser(user), demo, mailReady}));
route('GET', '/health', () => ({ok:true}));
route('POST', '/auth/signup', async ({req, res}) => {
  throttle(req);
  const input = await body(req);
  const email = validEmail(input);
  const name = field(input, 'name', 2, 90);
  const password = passwordField(input);
  if (one('SELECT id FROM users WHERE email=?', email)) error(409, 'That email already has an account.');
  const id = transaction(() => {
    const member = addUser(name,email,password,'volunteer');
    addDomainMember(run,member);
    return member;
  });
  const user = {id, name, email, role: 'volunteer'};
  createSession(user, res);
  return {user};
});
route('POST', '/auth/login', async ({req, res}) => {
  throttle(req);
  const input = await body(req);
  const email = validEmail(input);
  const password = passwordField(input);
  const user = one('SELECT * FROM users WHERE email=?', email);
  if (!matches(password, user?.password || dummy) || !user) error(401, 'Email or password is incorrect.');
  createSession(user, res);
  return {user: publicUser(user)};
});
route('POST', '/auth/logout', ({user, res}) => {
  if (user) run('DELETE FROM sessions WHERE id=?', user.sid);
  res.setHeader('Set-Cookie', cookie('', 0));
  return {ok: true};
});
route('GET', '/events', ({user}) => all(`SELECT e.*,count(r.user_id) AS registered,count(r.checked_in_at) AS attended,
    max(CASE WHEN r.user_id=? THEN r.ticket END) AS my_ticket,
    max(CASE WHEN r.user_id=? THEN r.checked_in_at END) AS my_checkin
  FROM events e LEFT JOIN registrations r ON e.id=r.event_id GROUP BY e.id ORDER BY e.starts_at`,
  user?.id || 0, user?.id || 0));
route('POST', '/events', async ({user, req}) => {
  requireEventEditor(user);
  const input = await body(req);
  return transaction(() => {
    requireEventEditor(user);
    const result = run('INSERT INTO events(title,description,location,starts_at,hours,slots,category) VALUES(?,?,?,?,?,?,?)',
      ...eventFields(input));
    return {id:Number(result.lastInsertRowid)};
  });
});
route('PATCH', '/events/(\\d+)', async ({user, req, params}) => {
  requireEventEditor(user);
  const input = await body(req);
  const id = Number(params[0]);
  return transaction(() => {
    requireEventEditor(user);
    const event = one(`SELECT e.*,count(r.user_id) AS registered,count(r.checked_in_at) AS attended
      FROM events e LEFT JOIN registrations r ON r.event_id=e.id WHERE e.id=? GROUP BY e.id`, id);
    if (!event) error(404, 'Event not found.');
    if (event.status !== 'upcoming') error(409, 'Only upcoming events can be edited.');
    if (new Date(event.starts_at) <= new Date() || event.attended) {
      error(409, 'Editing closes when the event starts or the first volunteer checks in.');
    }
    const fields = eventFields(input, event);
    if (Number(input.slots) < event.registered) error(409, 'Members required cannot be lower than the number already registered.');
    run('UPDATE events SET title=?,description=?,location=?,starts_at=?,hours=?,slots=?,category=? WHERE id=?', ...fields, id);
    return {id};
  });
});
route('PATCH', '/events/(\\d+)/status', async ({user, req, params}) => {
  requireEventEditor(user);
  const status = choice(await body(req),'status',['completed','cancelled']);
  const id = Number(params[0]);
  return transaction(() => {
    requireEventEditor(user);
    const event = one('SELECT status FROM events WHERE id=?',id);
    if (!event) error(404,'Event not found.');
    if (event.status === status) return {id,status};
    if (event.status !== 'upcoming') error(409,'This event already has a final status.');
    run('UPDATE events SET status=? WHERE id=?',status,id);
    return {id,status};
  });
});
route('POST', '/events/(\\d+)/register', ({user, params}) => {
  requireEventEditor(user);
  const id = Number(params[0]);
  return transaction(() => {
    const event = one('SELECT * FROM events WHERE id=?', id);
    if (!event) error(404, 'Event not found.');
    const existing = one('SELECT ticket FROM registrations WHERE event_id=? AND user_id=?', id, user.id);
    if (existing) return existing;
    if (event.status !== 'upcoming' || new Date(event.starts_at) <= new Date()) error(409, 'Registration has closed.');
    if (one('SELECT count(*) AS total FROM registrations WHERE event_id=?', id).total >= event.slots) {
      error(409, 'This event is full.');
    }
    const ticket = randomBytes(8).toString('base64url');
    run('INSERT INTO registrations(event_id,user_id,ticket) VALUES(?,?,?)', id, user.id, ticket);
    return {ticket};
  });
});
route('GET', '/events/(\\d+)/qr', ({user, params, res}) => {
  requireUser(user);
  const row = one('SELECT ticket FROM registrations WHERE event_id=? AND user_id=?', Number(params[0]), user.id);
  if (!row) error(404, 'Ticket not found.');
  res.writeHead(200, {'Content-Type': 'image/svg+xml'});
  res.end(ticketQr(row.ticket));
});
route('POST', '/events/check-in', async ({user, req}) => {
  requireEventEditor(user);
  const ticket = field(await body(req),'ticket',11,11);
  return transaction(() => {
    requireEventEditor(user);
    const row = one(`SELECT r.checked_in_at,e.title AS event,u.name,e.starts_at,e.hours,e.status
      FROM registrations r JOIN events e ON r.event_id=e.id JOIN users u ON r.user_id=u.id WHERE r.ticket=?`,ticket);
    if (!row) error(404,'Ticket not found.');
    if (row.checked_in_at) return {name:row.name,event:row.event,already:true};
    if (row.status !== 'upcoming') error(409,'Check-in is closed for this event.');
    const starts = new Date(row.starts_at).getTime();
    const now = Date.now();
    if (now < starts - 30 * 60000 || now > starts + (row.hours + 1) * 3600000) {
      error(409,'Check-in opens 30 minutes before the event and closes an hour after it ends.');
    }
    run('UPDATE registrations SET checked_in_at=? WHERE ticket=?',new Date(now).toISOString(),ticket);
    return {name:row.name,event:row.event,already:false};
  });
});
route('GET', '/members', ({user}) => {
  requireTeam(user);
  return all('SELECT id,name,role,office FROM users ORDER BY name');
});
route('PATCH', '/members/(\\d+)', async ({user, req, params}) => {
  requireUser(user);
  if (user.role !== 'admin') error(403, 'Only admins can manage roles.');
  const role = choice(await body(req), 'role', ['admin','core','volunteer']);
  const id = Number(params[0]);
  if (user.id === id) error(409, 'Ask another admin to change your role.');
  return transaction(() => {
    const member = one('SELECT office FROM users WHERE id=?',id);
    if (!member) error(404,'Member not found.');
    if (member.office && role !== 'admin') error(409,'Reassign the leadership office before changing this member’s Admin role.');
    run('UPDATE users SET role=? WHERE id=?',role,id);
    return {ok:true};
  });
});
route('PATCH', '/members/(\\d+)/office', async ({user, req, params}) => {
  requireUser(user);
  if (user.role !== 'admin') error(403, 'Only admins can assign leadership positions.');
  const office = choice(await body(req), 'office', ['president', 'vice-president', null]);
  const id = Number(params[0]);
  return transaction(() => {
    const member = one('SELECT role,name,office FROM users WHERE id=?',id);
    if (!member) error(404,'Member not found.');
    if (office && member.role !== 'admin') error(409,'Assign the Admin role before assigning a leadership office.');
    if (member.office===office) return {ok:true};
    if (office) run('UPDATE users SET office=NULL WHERE office=? AND id!=?', office, id);
    run('UPDATE users SET office=? WHERE id=?', office, id);
    auditDirectory(run,user.id,null,office ? `Assigned ${member.name} as ${office.replace('-',' ')}.` : `Cleared ${member.name}’s leadership office.`);
    return {ok: true};
  });
});
route('GET', '/reports', ({user}) => {
  requireUser(user);
  return all(`SELECT r.id,r.title,r.description,r.location,r.kind,r.status,r.created_at,
    r.photo IS NOT NULL AS has_photo, u.name AS author_name FROM reports r JOIN users u ON r.author=u.id
    WHERE r.kind='drive' AND (? OR r.author=?) ORDER BY r.id DESC`, Number(team(user)), user.id);
});
route('GET', '/reports/(\\d+)/photo', ({user, res, params}) => {
  requireUser(user);
  const row = one("SELECT photo,mime FROM reports WHERE id=? AND kind='drive' AND (? OR author=?)",
    Number(params[0]), Number(team(user)), user.id);
  if (!row?.photo) error(404, 'Photo not found.');
  res.writeHead(200, {'Content-Type':row.mime});
  res.end(Buffer.from(row.photo));
});
route('POST', '/reports', async ({user, req}) => {
  requireUser(user);
  const i = await body(req, 4_020_000);
  const [image, mime] = imageData(i.photo);
  const result = run('INSERT INTO reports(title,description,location,kind,photo,mime,author) VALUES(?,?,?,?,?,?,?)',
    field(i,'title'), field(i,'description',1,3000), field(i,'location'), choice(i,'kind',['drive']),
    image, mime, user.id);
  return {id: Number(result.lastInsertRowid)};
});
route('PATCH', '/reports/(\\d+)', async ({user, req, params}) => {
  requireTeam(user);
  const status = choice(await body(req), 'status', ['submitted','in progress','completed']);
  if (!run("UPDATE reports SET status=? WHERE id=? AND kind='drive'", status, Number(params[0])).changes) error(404, 'Report not found.');
  return {ok: true};
});
route('GET', '/notices/subscription', ({user}) => {
  requireUser(user);
  return {subscribed: !!one('SELECT email FROM subscribers WHERE email=?',user.email)};
});
route('POST', '/notices/subscription', async ({user, req}) => {
  requireUser(user);
  const i = await body(req);
  if (i.subscribe === true) run('INSERT OR IGNORE INTO subscribers(email) VALUES(?)', user.email);
  else if (i.subscribe === false) transaction(() => {
    run('DELETE FROM subscribers WHERE email=?', user.email);
    run("DELETE FROM outbox WHERE recipient=? AND sent_at IS NULL AND dedupe LIKE 'notice:%'", user.email);
  });
  else error(400, 'Enter a subscription preference.');
  return {subscribed:i.subscribe};
});
route('GET', '/dashboard', ({user}) => {
  requireUser(user);
  const scope = leadDomain(one,user);
  const where = scope
    ? ' WHERE r.user_id IN (SELECT user_id FROM domain_members WHERE domain_id=?) AND r.checked_in_at IS NOT NULL'
    : ' WHERE (? OR r.user_id=?) AND r.checked_in_at IS NOT NULL';
  const args = scope ? [scope] : [Number(team(user)),user.id];
  const totals = one('SELECT count(*) as attendance,coalesce(sum(e.hours),0) AS hours FROM registrations r JOIN events e ON r.event_id=e.id' + where, ...args);
  const turnout = all('SELECT e.title, count(*) AS attendance,sum(e.hours) AS hours FROM registrations r JOIN events e ON r.event_id=e.id' + where +
    ' GROUP BY e.id ORDER BY e.starts_at DESC LIMIT 12', ...args);
  const driveCounts = scope ? [] : all(`SELECT substr(created_at,1,7) AS month,count(*) AS completed FROM reports
    WHERE (? OR author=?) AND kind='drive' AND status='completed' GROUP BY month ORDER BY month DESC`, ...args);
  return {...totals, turnout, drives:driveCounts.reduce((sum,row)=>sum+row.completed,0), driveCounts};
});

const media = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json; charset=utf-8'};
const brandLogos = ['kiit-logo.png','kaews-logo.png'];
const files = new Map([
  ['/', 'index.html'], ['/styles.css','styles.css'], ['/app.js','app.js'], ['/favicon.svg','favicon.svg'],
  ...brandLogos.map(name=>['/'+name,name]),
  ...['lead','feeding','rescue','volunteers'].map((name) => [`/images/${name}.jpg`,`images/${name}.jpg`]),
  ['/api/docs','api.html'], ['/api/openapi.json','openapi.json'],
  ...['jsQR.js','lenis.mjs','lenis.css'].map(name=>['/vendor/'+name,'vendor/'+name])
]);

const server = createServer(async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('Permissions-Policy','camera=(self), microphone=(), geolocation=()');
  const json = (status,value) => {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(value));
  };
  try {
    const url = new URL(req.url, 'http://localhost');
    const file = files.get(url.pathname);
    if (file && req.method === 'GET') {
      const asset = join(root,'public',file);
      if (brandLogos.includes(file) && !existsSync(asset)) error(404,'Logo not found.');
      const content = readFileSync(asset);
      res.writeHead(200, {'Content-Type':media[extname(file)]});
      res.end(content);
      return;
    }
    if (!url.pathname.startsWith('/api/')) error(404,'Page not found.');
    res.setHeader('Cache-Control','private, no-store');
    if (req.headers['sec-fetch-site'] === 'cross-site') error(403,'Open the hub to make this request.');
    for (const item of routes) {
      const match = item.pattern.exec(url.pathname);
      if (!match || req.method !== item.method) continue;
      const result = await item.handler({req,res,user:session(req),params:match.slice(1)});
      if (!res.writableEnded) json(200,result);
      return;
    }
    error(404,'API route not found.');
  } catch (failure) {
    if (!failure.status) console.error(failure);
    if (!res.headersSent) json(failure.status || 500,{error:failure.status ? failure.message : 'Something went wrong. Try again.'});
    else res.end();
  }
});
server.requestTimeout = 30000;
server.listen(Number(process.env.PORT || 4173),process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'), () => {
  console.log(`KAEWS Chronicle listening on port ${server.address().port}${demo ? ' (demo mode)' : ''}`);
});
