import {donationQr} from './qr.mjs';

const domains = [
  ['marketing', 'Marketing'],
  ['general-volunteer', 'General Volunteer'],
  ['social-media', 'Social Media'],
  ['content-creation', 'Content Creation'],
  ['graphic-design', 'Graphic Designing'],
  ['pr', 'PR'],
  ['content-writing', 'Content Writing']
];
const platforms = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com'],
  linkedin: ['linkedin.com'],
  youtube: ['youtube.com', 'youtu.be'],
  x: ['x.com', 'twitter.com']
};
const formats = new Map([
  ['image/jpeg', 8_000_000], ['image/png', 8_000_000], ['image/webp', 8_000_000],
  ['image/gif', 8_000_000], ['video/mp4', 24_000_000], ['video/webm', 24_000_000]
]);

export function addDomainMember(run, id) {
  run(`INSERT OR IGNORE INTO domain_members(user_id,domain_id)
    SELECT ?,id FROM domains WHERE slug='general-volunteer'`, id);
}

export function auditDirectory(run,actor,domain,summary) {
  run('INSERT INTO directory_changes(actor_id,domain_id,summary) VALUES(?,?,?)',actor,domain,summary);
}

export function leadDomain(one,user) {
  if (!user || user.role==='admin') return null;
  return one("SELECT domain_id FROM domain_members WHERE user_id=? AND position='lead'",user.id)?.domain_id ?? null;
}

export function seedSociety({run, one, transaction, demo}) {
  transaction(() => {
    const firstSetup = !one('SELECT id FROM domains LIMIT 1');
    for (const domain of domains) run('INSERT OR IGNORE INTO domains(slug,name) VALUES(?,?)', ...domain);
    run(`INSERT OR IGNORE INTO domain_members(user_id,domain_id)
      SELECT users.id,domains.id FROM users CROSS JOIN domains WHERE domains.slug='general-volunteer'`);
    if (demo && firstSetup) {
      run(`UPDATE domain_members SET position='lead' WHERE user_id=(SELECT id FROM users WHERE email='core@kaews.test')`);
      run(`UPDATE domain_members SET position='poc' WHERE user_id=(SELECT id FROM users WHERE email='volunteer@kaews.test')`);
    }
    run(`INSERT OR IGNORE INTO rescue_details(report_id,domain_id,occurred_at,contribution)
      SELECT r.id,m.domain_id,replace(r.created_at,' ','T')||'Z','' FROM reports r
      JOIN domain_members m ON m.user_id=r.author WHERE r.kind='rescue'`);
  });
}

function mediaMatches(mime, data) {
  const ascii = (start,end) => data.toString('ascii',start,end);
  const hex = (start,end) => data.subarray(start,end).toString('hex');
  switch (mime) {
    case 'image/jpeg': return hex(0,3) === 'ffd8ff';
    case 'image/png': return hex(0,8) === '89504e470d0a1a0a';
    case 'image/webp': return ascii(0,4) === 'RIFF' && ascii(8,12) === 'WEBP';
    case 'image/gif': return ['GIF87a','GIF89a'].includes(ascii(0,6));
    case 'video/mp4': return ascii(4,8) === 'ftyp';
    case 'video/webm': return hex(0,4) === '1a45dfa3' && data.subarray(0,128).includes(Buffer.from('webm'));
    default: return false;
  }
}

function serveMedia(req, res, mime, bytes) {
  const content = Buffer.from(bytes);
  const size = content.length;
  const headers = {'Content-Type': mime, 'Accept-Ranges':'bytes'};
  if (!req.headers.range) {
    res.writeHead(200, {...headers,'Content-Length':size});
    res.end(content);
    return;
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  const start = range?.[1] ? Number(range[1]) : Math.max(0, size - Number(range?.[2]));
  const end = range?.[1] && range[2] ? Math.min(size-1,Number(range[2])) : size-1;
  if (!range || (!range[1] && !range[2]) || !Number.isSafeInteger(start) || start >= size || end < start) {
    res.writeHead(416, {...headers,'Content-Range':`bytes */${size}`});
    res.end();
    return;
  }
  res.writeHead(206, {...headers,'Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':end-start+1});
  res.end(content.subarray(start,end+1));
}

export function registerSocietyRoutes({
  route, run, one, all, transaction, body, readBytes, field, choice, imageData,
  validEmail, error, requireUser, requireEventEditor, optionalCount
}) {
  const societyManager = (user) => user?.role === 'admin';
  const leads = (user, domain) => Boolean(one(
    "SELECT 1 FROM domain_members WHERE user_id=? AND domain_id=? AND position='lead'", user.id, domain));
  const canManageDomain = (user, domain) => societyManager(user) || leads(user, domain);
  const currentUser = (id) => one('SELECT id,role,office FROM users WHERE id=?',id);
  const attendanceSql = '(SELECT count(*) FROM registrations r WHERE r.user_id=u.id AND r.checked_in_at IS NOT NULL)';
  const contactsSql = `u.id,u.name,u.office,CASE WHEN c.show_email THEN c.email END AS email,
    CASE WHEN c.show_phone THEN c.phone END AS phone,${attendanceSql} AS attended`;
  const editableContact = `u.id,u.name,u.office,c.email,c.phone,coalesce(c.show_email,0) AS show_email,
    coalesce(c.show_phone,0) AS show_phone,m.domain_id`;

  function requireAdmin(user) {
    requireUser(user);
    if (!societyManager(currentUser(user.id))) error(403,'The Admin role is required.');
  }

  function domainSettings(user,id) {
    if (!canManageDomain(user,id)) error(403,'You can only manage your own domain.');
    const domain = one('SELECT id,name FROM domains WHERE id=?',id);
    if (!domain) error(404,'Domain not found.');
    return domain;
  }

  function completedEvent(id) {
    const event = one('SELECT status FROM events WHERE id=?',id);
    if (!event) error(404,'Event not found.');
    if (event.status !== 'completed') error(409,'Event media opens after an admin marks the event completed.');
  }

  route('GET','/events/(\\d+)/media',({params}) => {
    const id = Number(params[0]);
    completedEvent(id);
    return all('SELECT id,filename,mime FROM event_media WHERE event_id=? ORDER BY id',id);
  });
  route('POST','/events/(\\d+)/media',async ({user,req,params}) => {
    requireEventEditor(user);
    const id = Number(params[0]);
    completedEvent(id);
    const mime = req.headers['content-type'];
    if (!formats.has(mime)) error(415,'Choose a JPEG, PNG, WebP, GIF, MP4, or WebM.');
    const content = await readBytes(req,formats.get(mime));
    if (!mediaMatches(mime,content)) error(400,'The file contents do not match its format.');
    const filename = field({filename: new URL(req.url,'http://localhost').searchParams.get('filename')},'filename',1,220);
    return transaction(() => {
      requireEventEditor(user);
      completedEvent(id);
      if (one('SELECT count(*) AS total FROM event_media WHERE event_id=?',id).total >= 20) {
        error(409,'This event has reached the 20-file gallery limit.');
      }
      const result = run('INSERT INTO event_media(event_id,filename,mime,content,uploaded_by) VALUES(?,?,?,?,?)',
        id,filename,mime,content,user.id);
      return {id:Number(result.lastInsertRowid)};
    });
  });
  route('GET','/events/(\\d+)/media/(\\d+)',({req,res,params}) => {
    const id = Number(params[0]);
    completedEvent(id);
    const row = one('SELECT mime,content FROM event_media WHERE event_id=? AND id=?',id,Number(params[1]));
    if (!row) error(404,'Event media not found.');
    serveMedia(req,res,row.mime,row.content);
  });

  route('GET','/directory',({user}) => {
    requireUser(user);
    const scope = leadDomain(one,user);
    const officers = all(`SELECT ${contactsSql} FROM users u LEFT JOIN directory_contacts c ON c.user_id=u.id
      WHERE u.office IS NOT NULL ORDER BY u.office`);
    const groups = all(`SELECT d.id,d.name,count(m.user_id) AS count FROM domains d LEFT JOIN domain_members m
      ON m.domain_id=d.id GROUP BY d.id ORDER BY d.id`);
    const contacts = all(`SELECT ${contactsSql},m.domain_id,m.position FROM domain_members m JOIN users u ON u.id=m.user_id
      LEFT JOIN directory_contacts c ON c.user_id=u.id WHERE m.position!='member' ORDER BY m.position,u.name`);
    return {
      officers,
      canAssign: societyManager(user),
      domains: groups.map(group => ({
        ...group,
        count:scope && scope!==group.id ? null : group.count,
        canManage: canManageDomain(user,group.id),
        contacts: contacts.filter(contact => contact.domain_id===group.id)
      }))
    };
  });
  route('POST','/domains',async ({user,req}) => {
    requireAdmin(user);
    const name = field(await body(req),'name',2,80);
    return transaction(() => {
      requireAdmin(user);
      if (one('SELECT 1 FROM domains WHERE name=? COLLATE NOCASE',name)) error(409,'A domain with this name already exists.');
      const slug = 'custom-' + (one('SELECT coalesce(max(id),0)+1 AS next FROM domains').next);
      const id = Number(run('INSERT INTO domains(slug,name) VALUES(?,?)',slug,name).lastInsertRowid);
      auditDirectory(run,user.id,id,`Created domain ${name}.`);
      return {id};
    });
  });
  route('PATCH','/domains/(\\d+)',async ({user,req,params}) => {
    requireUser(user);
    const id = Number(params[0]);
    const name = field(await body(req),'name',2,80);
    return transaction(() => {
      const domain = domainSettings(currentUser(user.id),id);
      if (domain.name === name) return {ok:true};
      if (one('SELECT 1 FROM domains WHERE name=? COLLATE NOCASE AND id!=?',name,id)) error(409,'A domain with this name already exists.');
      run('UPDATE domains SET name=? WHERE id=?',name,id);
      auditDirectory(run,user.id,id,`Renamed ${domain.name} to ${name}.`);
      return {ok:true};
    });
  });
  route('GET','/directory/history(?:/(\\d+))?',({user,params}) => {
    requireUser(user);
    const domain = params[0] ? Number(params[0]) : null;
    if (domain) domainSettings(user,domain);
    else requireAdmin(user);
    return all(`SELECT h.id,h.summary,h.created_at,u.name AS actor,d.name AS domain FROM directory_changes h
      JOIN users u ON u.id=h.actor_id LEFT JOIN domains d ON d.id=h.domain_id
      WHERE (? IS NULL OR h.domain_id=?) ORDER BY h.id DESC LIMIT 100`,domain,domain);
  });
  route('GET','/domains/(\\d+)/members',({user,params}) => {
    requireUser(user);
    const id = Number(params[0]);
    if (!canManageDomain(user,id)) error(403,'This roster is available to your domain lead and society leadership.');
    if (!one('SELECT id FROM domains WHERE id=?',id)) error(404,'Domain not found.');
    return all(`SELECT ${contactsSql},m.domain_id,m.position FROM domain_members m JOIN users u ON u.id=m.user_id
      LEFT JOIN directory_contacts c ON c.user_id=u.id WHERE (? OR m.domain_id=?) ORDER BY u.name`, Number(societyManager(user)),id);
  });
  route('PUT','/domains/(\\d+)/members/(\\d+)',async ({user,req,params}) => {
    requireUser(user);
    const [domain,member] = params.map(Number);
    const input = await body(req);
    const position = choice(input,'position',['member','lead','poc']);
    return transaction(() => {
      const manager = currentUser(user.id);
      const global = societyManager(manager);
      if (!canManageDomain(manager,domain)) error(403,'You can only change your own domain.');
      const current = one('SELECT domain_id,position FROM domain_members WHERE user_id=?',member);
      if (!current || !one('SELECT id FROM domains WHERE id=?',domain)) error(404,'Domain or member not found.');
      if (!global && (current.domain_id!==domain || (position!==current.position && (position==='lead' || current.position==='lead')))) {
        error(403,'Only society leadership can move members between domains or assign a domain lead.');
      }
      if (current.domain_id===domain && current.position===position) return {ok:true};
      if (position==='lead') {
        const previous = one(`SELECT u.name FROM domain_members m JOIN users u ON u.id=m.user_id
          WHERE domain_id=? AND position='lead' AND user_id!=?`,domain,member);
        if (previous) {
          run("UPDATE domain_members SET position='member' WHERE domain_id=? AND position='lead'",domain);
          auditDirectory(run,user.id,domain,`Changed ${previous.name} from lead to member.`);
        }
      }
      run('UPDATE domain_members SET domain_id=?,position=? WHERE user_id=?',domain,position,member);
      const {name} = one('SELECT name FROM users WHERE id=?',member);
      if (current.domain_id!==domain) auditDirectory(run,user.id,current.domain_id,`Moved ${name} out of this domain.`);
      auditDirectory(run,user.id,domain,`Assigned ${name} as ${position==='poc' ? 'point of contact' : position}.`);
      return {ok:true};
    });
  });
  function contactEditor(user,id) {
    const target = one(`SELECT ${editableContact} FROM users u JOIN domain_members m ON m.user_id=u.id
      LEFT JOIN directory_contacts c ON c.user_id=u.id WHERE u.id=?`,id);
    if (!target) error(404,'Member not found.');
    if (id!==user.id && !societyManager(user) && (target.office || !leads(user,target.domain_id))) {
      error(403,'You can only update contact details within your domain.');
    }
    return target;
  }
  route('GET','/directory/contacts/(\\d+)',({user,params}) => {
    requireUser(user);
    return contactEditor(user,Number(params[0]));
  });
  route('PATCH','/directory/contacts/(\\d+)',async ({user,req,params}) => {
    requireUser(user);
    const id = Number(params[0]);
    const input = await body(req);
    return transaction(() => {
      const target = contactEditor(currentUser(user.id),id);
      const name = input.name===undefined ? target.name : field(input,'name',2,90);
      const phone = input.phone===undefined ? target.phone : field(input,'phone',0,30) || null;
      if (phone && (!/^[+()\d. -]{7,30}$/.test(phone) || phone.replace(/\D/g,'').length < 7)) error(400,'Enter a valid phone number.');
      const email = input.email===undefined ? target.email : (input.email ? validEmail(input) : null);
      const showPhone = input.show_phone===undefined ? target.show_phone : Number(choice(input,'show_phone',[true,false]));
      const showEmail = input.show_email===undefined ? target.show_email : Number(choice(input,'show_email',[true,false]));
      const changes = [
        [name!==target.name,'name'],[phone!==target.phone,'phone'],[email!==target.email,'email'],
        [showPhone!==target.show_phone,'phone visibility'],[showEmail!==target.show_email,'email visibility']
      ].filter(([changed])=>changed).map(([,label])=>label);
      if (!changes.length) return {ok:true};
      run('UPDATE users SET name=? WHERE id=?',name,id);
      run(`INSERT INTO directory_contacts(user_id,phone,email,show_phone,show_email) VALUES(?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,email=excluded.email,
        show_phone=excluded.show_phone,show_email=excluded.show_email`,id,phone,email,showPhone,showEmail);
      auditDirectory(run,user.id,target.office ? null : target.domain_id,`Updated ${changes.join(', ')} for ${target.name}.`);
      return {ok:true};
    });
  });
  route('GET','/directory/attendance/(\\d+)',({user,params}) => {
    requireUser(user);
    const id = Number(params[0]);
    const member = one(`SELECT u.name,u.office,m.domain_id,m.position FROM users u
      JOIN domain_members m ON m.user_id=u.id WHERE u.id=?`,id);
    if (!member || (id!==user.id && !member.office && member.position==='member' && !canManageDomain(user,member.domain_id))) {
      error(404,'Member attendance not found.');
    }
    return {
      name:member.name,
      events:all(`SELECT e.title,e.starts_at,r.checked_in_at FROM registrations r JOIN events e ON e.id=r.event_id
        WHERE r.user_id=? AND r.checked_in_at IS NOT NULL ORDER BY e.starts_at DESC`,id)
    };
  });
  route('GET','/directory/me',({user}) => {
    requireUser(user);
    return contactEditor(user,user.id);
  });

  function rescueAccess(user,id) {
    requireUser(user);
    const report = one(`SELECT r.author,d.domain_id FROM reports r JOIN rescue_details d ON d.report_id=r.id
      WHERE r.id=? AND r.kind='rescue'`,id);
    if (!report || (report.author!==user.id && !canManageDomain(user,report.domain_id))) error(404,'Rescue report not found.');
    return report;
  }

  route('GET','/rescues',({user}) => {
    requireUser(user);
    const donationEnabled = Boolean(one("SELECT 1 FROM donation_settings WHERE id=1 AND upi_id!=''"));
    const rows = all(`SELECT r.id,r.title,r.description,r.location,r.author,r.status,r.photo IS NOT NULL AS legacy_photo,
      d.domain_id,d.occurred_at,d.contribution,u.name AS reporter,g.name AS domain_name
      FROM reports r JOIN rescue_details d ON d.report_id=r.id JOIN users u ON u.id=r.author JOIN domains g ON g.id=d.domain_id
      WHERE r.kind='rescue' AND (? OR r.author=? OR d.domain_id IN
      (SELECT domain_id FROM domain_members WHERE user_id=? AND position='lead')) ORDER BY d.occurred_at DESC,r.id DESC`,
      Number(societyManager(user)),user.id,user.id);
    return rows.map(row => ({
      ...row,
      canManage:canManageDomain(user,row.domain_id),
      donationEnabled,
      photos:all('SELECT id FROM rescue_photos WHERE report_id=? ORDER BY id',row.id).map(photo=>photo.id)
    }));
  });
  route('POST','/rescues',async ({user,req}) => {
    requireUser(user);
    const input = await body(req,16_030_000);
    const occurred = new Date(field(input,'occurred_at',20,35));
    if (!Number.isFinite(occurred.getTime()) || occurred > new Date()) error(400,'Enter the date and time the rescue took place.');
    const description = field(input,'description',1,4000);
    const contribution = field(input,'contribution',1,3000);
    if (!Array.isArray(input.photos) || input.photos.length > 4) error(400,'Add up to four rescue photos.');
    const photos = input.photos.map(photo => {
      const image = imageData(photo);
      if (!image[0]) error(400,'Choose a valid rescue photo.');
      return image;
    });
    return transaction(() => {
      const domain = one('SELECT domain_id FROM domain_members WHERE user_id=?',user.id).domain_id;
      const id = Number(run(`INSERT INTO reports(title,description,location,kind,author) VALUES(?,?,?,'rescue',?)`,
        field(input,'title'),description,field(input,'location'),user.id).lastInsertRowid);
      run('INSERT INTO rescue_details VALUES(?,?,?,?)',id,domain,occurred.toISOString(),contribution);
      for (const [photo,mime] of photos) run('INSERT INTO rescue_photos(report_id,mime,content) VALUES(?,?,?)',id,mime,photo);
      return {id};
    });
  });
  route('GET','/rescues/(\\d+)/photos/(\\d+)',({user,req,res,params}) => {
    const [id,photoId] = params.map(Number);
    rescueAccess(user,id);
    const photo = photoId===0
      ? one('SELECT photo AS content,mime FROM reports WHERE id=?',id)
      : one('SELECT content,mime FROM rescue_photos WHERE id=? AND report_id=?',photoId,id);
    if (!photo?.content) error(404,'Photo not found.');
    serveMedia(req,res,photo.mime,photo.content);
  });
  route('PATCH','/rescues/(\\d+)',async ({user,req,params}) => {
    const id = Number(params[0]);
    rescueAccess(user,id);
    const status = choice(await body(req),'status',['submitted','in progress','completed']);
    return transaction(() => {
      const manager = currentUser(user.id);
      const report = rescueAccess(manager,id);
      if (!canManageDomain(manager,report.domain_id)) error(403,'Only the domain lead or society leadership can update this rescue.');
      run('UPDATE reports SET status=? WHERE id=?',status,id);
      return {ok:true};
    });
  });

  route('GET','/rescues/(\\d+)/donation-qr',({user,res,params}) => {
    const id = Number(params[0]);
    rescueAccess(user,id);
    const settings = one("SELECT upi_id,payee FROM donation_settings WHERE id=1 AND upi_id!=''");
    if (!settings) error(404,'Donations are not configured.');
    res.writeHead(200,{'Content-Type':'image/svg+xml'});
    res.end(donationQr(settings.upi_id,settings.payee,id));
  });
  route('GET','/donation-settings',({user}) => {
    requireAdmin(user);
    return one('SELECT upi_id,payee FROM donation_settings WHERE id=1') ||
      {upi_id:'',payee:'KIIT Animal and Environmental Welfare Society'};
  });
  route('PUT','/donation-settings',async ({user,req}) => {
    requireAdmin(user);
    const input = await body(req);
    const upi = field(input,'upi_id',0,100);
    if (upi && !/^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/i.test(upi)) error(400,'Enter a UPI ID in name@provider format.');
    const payee = field(input,'payee',1,100);
    return transaction(() => {
      requireAdmin(user);
      run(`INSERT INTO donation_settings VALUES(1,?,?) ON CONFLICT(id)
        DO UPDATE SET upi_id=excluded.upi_id,payee=excluded.payee`,upi,payee);
      return {ok:true};
    });
  });

  route('GET','/front-page',() => ({
    tagline:one('SELECT tagline FROM front_page_settings WHERE id=1').tagline,
    leaders:all(`SELECT id,name,designation,description,photo IS NOT NULL AS has_photo
      FROM front_page_leaders ORDER BY id`)
  }));
  route('PATCH','/front-page/settings',async ({user,req}) => {
    requireAdmin(user);
    const tagline = field(await body(req),'tagline',1,140);
    return transaction(() => {
      requireAdmin(user);
      run('UPDATE front_page_settings SET tagline=? WHERE id=1',tagline);
      return {tagline};
    });
  });
  route('PATCH','/front-page/leadership/(\\d+)',async ({user,req,params}) => {
    requireAdmin(user);
    const id = Number(params[0]);
    const input = await body(req,4_020_000);
    const name = field(input,'name',1,120);
    const designation = field(input,'designation',0,160) || null;
    const description = field(input,'description',1,2400);
    let photo, mime;
    if (input.photo !== undefined && input.photo !== null) {
      if (!input.photo) error(400,'Choose a valid portrait image.');
      [photo,mime] = imageData(input.photo);
    }
    return transaction(() => {
      requireAdmin(user);
      if (!run('UPDATE front_page_leaders SET name=?,designation=?,description=? WHERE id=?',name,designation,description,id).changes) {
        error(404,'Leadership card not found.');
      }
      if (input.photo !== undefined) {
        run('UPDATE front_page_leaders SET photo=?,photo_mime=? WHERE id=?',photo ?? null,mime ?? null,id);
      }
      return {ok:true};
    });
  });
  route('GET','/front-page/leadership/(\\d+)/photo',({req,res,params}) => {
    const leader = one('SELECT photo,photo_mime FROM front_page_leaders WHERE id=?',Number(params[0]));
    if (!leader?.photo) error(404,'Portrait not found.');
    serveMedia(req,res,leader.photo_mime,leader.photo);
  });
  route('GET','/front-page/social',() => all('SELECT id,handle,platform,url FROM front_page_social ORDER BY id'));
  route('PATCH','/front-page/social/(\\d+)',async ({user,req,params}) => {
    requireAdmin(user);
    const input = await body(req);
    const id = Number(params[0]);
    const handle = '@' + field(input,'handle',1,31).replace(/^@/,'');
    if (!/^@[a-z0-9._]{1,30}$/i.test(handle) || /^@\.|\.$|\.\./.test(handle)) {
      error(400,'Enter a handle of up to 30 letters, numbers, dots, or underscores.');
    }
    const platform = choice(input,'platform',[null,'instagram']);
    const url = platform === 'instagram' ? `https://www.instagram.com/${handle.slice(1)}/` : null;
    return transaction(() => {
      requireAdmin(user);
      if (one('SELECT id FROM front_page_social WHERE handle=? AND id!=?',handle,id)) error(409,'That handle is already listed.');
      if (!run('UPDATE front_page_social SET handle=?,platform=?,url=? WHERE id=?',handle,platform,url,id).changes) {
        error(404,'Social account not found.');
      }
      return {id,handle,platform,url};
    });
  });

  route('GET','/social',() => all('SELECT platform,url FROM social_links ORDER BY platform'));
  route('PUT','/social',async ({user,req}) => {
    requireUser(user);
    const input = await body(req);
    const links = Object.entries(platforms).map(([platform,hosts]) => {
      const value = typeof input[platform]==='string' ? input[platform].trim() : '';
      if (!value) return [platform,null];
      let url;
      try { url = new URL(value); } catch { error(400,`Enter a full HTTPS profile URL for ${platform}.`); }
      if (url.protocol!=='https:' || url.username || url.password || url.port || !hosts.includes(url.hostname.replace(/^www\./,'')) ||
          url.pathname==='/' || value.length>500) error(400,`Enter a valid ${platform} profile URL.`);
      return [platform,url.href];
    });
    return transaction(() => {
      if (!societyManager(currentUser(user.id))) error(403,'Only society leadership can update social handles.');
      for (const [platform,url] of links) {
        if (url) run('INSERT INTO social_links VALUES(?,?) ON CONFLICT(platform) DO UPDATE SET url=excluded.url',platform,url);
        else run('DELETE FROM social_links WHERE platform=?',platform);
      }
      return {ok:true};
    });
  });

  route('GET','/society-dashboard',({user}) => {
    requireUser(user);
    const scope = leadDomain(one,user);
    const groups = all(`SELECT d.id,d.name,count(m.user_id) AS members FROM domains d LEFT JOIN domain_members m
      ON m.domain_id=d.id WHERE (? IS NULL OR d.id=?) GROUP BY d.id ORDER BY d.id`,scope,scope);
    if (scope) {
      const {actual,reported,resolved} = domainNumbers(scope);
      return {scopeDomain:scope,events:reported.events ?? actual.events,members:reported.members ?? actual.members,
        rescues:reported.rescues ?? actual.rescues,resolved,reported,canEditSocial:false,
        domains:groups.map(group=>({...group,canManage:true}))};
    }
    return {
      scopeDomain:null,
      events:one("SELECT count(*) AS total FROM events WHERE status='completed'").total,
      members:one('SELECT count(*) AS total FROM users').total,
      rescues:one("SELECT count(*) AS total FROM reports WHERE kind='rescue'").total,
      resolved:one("SELECT count(*) AS total FROM reports WHERE kind='rescue' AND status='completed'").total,
      canEditSocial:societyManager(user),
      domains:groups.map(group=>({...group,canManage:canManageDomain(user,group.id)}))
    };
  });

  function domainNumbers(id) {
    const events = one(`SELECT count(DISTINCT e.id) AS n FROM events e JOIN registrations r ON r.event_id=e.id
      JOIN domain_members m ON m.user_id=r.user_id WHERE e.status='completed' AND r.checked_in_at IS NOT NULL AND m.domain_id=?`,id).n;
    const members = one('SELECT count(*) AS n FROM domain_members WHERE domain_id=?',id).n;
    const rescue = one(`SELECT count(*) AS n,count(CASE WHEN r.status='completed' THEN 1 END) AS resolved FROM rescue_details d
      JOIN reports r ON r.id=d.report_id WHERE d.domain_id=? AND r.kind='rescue'`,id);
    const reported = one('SELECT events,members,rescues FROM domain_metrics WHERE domain_id=?',id) ||
      {events:null,members:null,rescues:null};
    return {actual:{events,members,rescues:rescue.n},reported,resolved:rescue.resolved};
  }
  route('GET','/domains/(\\d+)/metrics',({user,params}) => {
    requireUser(user);
    const id = Number(params[0]);
    return {domain:domainSettings(user,id),...domainNumbers(id)};
  });
  route('PUT','/domains/(\\d+)/metrics',async ({user,req,params}) => {
    requireUser(user);
    const id = Number(params[0]);
    const input = await body(req);
    return transaction(() => {
      domainSettings(currentUser(user.id),id);
      const metrics = ['events','members','rescues'].map(name=>optionalCount(input,name));
      run(`INSERT INTO domain_metrics VALUES(?,?,?,?) ON CONFLICT(domain_id) DO UPDATE
        SET events=excluded.events,members=excluded.members,rescues=excluded.rescues`,id,...metrics);
      return {ok:true};
    });
  });
}
