const main = document.querySelector('#main');
const loadingStatus = document.querySelector('#page-loading');
const account = document.querySelector('#account');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
let lenis;
let lenisModule;
const pages = ['home', 'events', 'tasks', 'reports', 'dashboard', 'forms', 'notices'];
const roleName = {admin:'Admin', core:'Core member', volunteer:'Volunteer'};
const officeName = {president:'President', 'vice-president':'Vice President'};
const eventStatusName = {upcoming:'Upcoming', completed:'Completed', cancelled:'Cancelled'};
const memberTitle = (member) => officeName[member.office] || roleName[member.role];
const stories = [
  {category:'Cover Story', title:'For the paws on campus.', image:'lead', alt:'A student volunteer comforting a campus dog',
    summary:'Meet the student volunteers caring for the animals we share our campus with.',
    body:'A water bowl by the library, a food round before class, a quiet minute with a wary dog. Campus animal welfare happens in small moments like these.\n\nThe KAEWS hub brings that work together. Check the events calendar to take a shift, use the rescue and drive log to share an update, and check your dashboard to see the hours you’ve put in.'},
  {category:'Food Drives', title:'Inside a campus feeding round', image:'feeding', alt:'Student volunteers preparing bowls of food for campus dogs',
    summary:'A look at the teamwork behind a regular feeding route.',
    body:'A feeding round starts with planning. The crew checks what supplies are available, agrees on a route, and shares the work of carrying, serving, and cleaning up.\n\nFind the next feeding drive in the events calendar. The event listing has the meeting point and the number of volunteer slots available.'},
  {category:'Rescue Desk', title:'From a report to a safe handover', image:'rescue', alt:'A volunteer holding a tabby kitten in a towel',
    summary:'How a clear location and photo can help the rescue team follow up.',
    body:'A clear report makes it easier for the team to find the animal and coordinate next steps. Include a campus landmark, the time you saw the animal, and a description of what you observed. Add a photo if you can take one safely.\n\nUse the Rescue Log to submit your report and follow its status as your domain lead reviews it.'},
  {category:'Volunteer Life', title:'Your first shift with KAEWS', image:'volunteers', alt:'Three students setting up an animal welfare event table',
    summary:'What to expect when you join the crew for the first time.',
    body:'Check the Events tab for dates, venues, and the number of members needed. If you already have a QR ticket, show it to the President or Vice President at check-in.\n\nVisit Head to find the names and contact details of your domain lead and points of contact. After check-in, the event’s hours appear on your dashboard.'}
];

let user = null;
let demo = false;
let mailReady = false;
let slide = 0;
let homeEvents = [];
let homeNotice = null;
let frontPageSettings = null;
let eventHistoryOpen = false;
let socials = [];
let frontPageSocials = [];
let rescueFilter = null;
let visibleRescues = [];
let googleForms = [];
let recruitmentTimer;
let recruitmentRevision = 0;
let rendering = 0;
let loadingTimer;
let toastTimer;
let stopCamera = () => {};
let afterLogin = null;
let authTicket = null;
const esc = (text = '') => String(text ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const isTeam = () => ['admin','core'].includes(user?.role);
const canEditEvents = () => user?.role === 'admin' && Boolean(officeName[user.office]);
const section = () => location.hash.slice(1).split('/')[0] || 'home';
const tz = 'Asia/Kolkata';
const when = (date) => new Intl.DateTimeFormat('en-IN',{
  dateStyle:'medium', timeStyle:'short', timeZone:tz
}).format(new Date(date)) + ' IST';
const day = (date, part) => new Intl.DateTimeFormat('en-IN',{[part]:part === 'day' ? 'numeric' : 'short',timeZone:tz}).format(new Date(date));
const img = (story, extra = '') => `<img src="/images/${story.image}.jpg" alt="${esc(story.alt)}" ${extra}>`;
const button = (title, action, type = '') => `<button type="button" class="btn ${type}" data-action="${action}">${title}</button>`;

async function api(path, method = 'GET', data) {
  const res = await fetch('/api' + path, {
    method,
    headers: data === undefined ? {} : {'Content-Type':'application/json'},
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'The request failed.');
  return result;
}

function flash(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 4200);
}

async function configureScrolling() {
  if (motionPreference.matches) {
    lenis?.destroy();
    lenis = undefined;
    return;
  }
  try {
    const {default: Lenis} = await (lenisModule ||= import('/vendor/lenis.mjs'));
    if (lenis || motionPreference.matches) return;
    // Keep the browser's touch momentum on iOS and Android.
    lenis = new Lenis({autoRaf:true,syncTouch:false});
    if (dialog.open) lenis.stop();
  } catch {
    // The page remains usable with browser scrolling if Lenis cannot load.
  }
}

function scrollToTarget(target) {
  if (lenis) {
    lenis.resize();
    lenis.scrollTo(target,{immediate:target===0});
  } else if (target===0) {
    window.scrollTo({top:0,behavior:'instant'});
  } else {
    target.scrollIntoView({behavior:motionPreference.matches ? 'instant' : 'smooth'});
  }
}

function linkAccount() {
  account.textContent = user ? `${user.name} · ${memberTitle(user)} ↗` : 'Volunteer login ↗';
}

function header(title, intro, controls = '') {
  return `<header class="page-head"><div><p class="kicker">KAEWS Chronicle</p><h1>${title}</h1><p>${intro}</p></div>${controls ? `<div class="actions">${controls}</div>` : ''}</header>`;
}

function gated(title, intro) {
  return header(title, intro, button('Sign in ↗','login')) +
    '<p class="empty">Sign in with your volunteer account to open this section.</p>';
}

function cover() {
  const story = stories[slide];
  const heading = frontPageSettings ? 'h2' : 'h1';
  return `${img(story, 'fetchpriority="high"')}<div class="hero-copy"><span class="eyebrow">${story.category}</span>
    <${heading}>${story.title}</${heading}><p>${story.summary}</p><div class="hero-bottom">
    <a href="#story/${slide}" class="text-link" data-action="story:${slide}">Read the story →</a>
    <div class="hero-steps"><button type="button" aria-label="Previous story" data-action="previous">‹</button>
    <button type="button" aria-label="Next story" data-action="next">›</button></div></div></div>`;
}

function frontPageIntro(settings) {
  const logos = [
    ['/kiit-logo.png','KIIT logo'],
    ['/kaews-logo.png','KAEWS (KIIT Animal and Environmental Welfare Society) logo']
  ];
  const admin = user?.role === 'admin';
  return `<section class="front-brand" aria-labelledby="front-tagline">
    <div class="front-logos">${logos.map(([src,alt]) => `<div class="front-logo">
      <img src="${src}" alt="${alt}" width="104" height="96" decoding="async">
      <span class="front-logo-placeholder" role="img" aria-label="${alt} unavailable" hidden>${alt === 'KIIT logo' ? 'KIIT' : 'KAEWS'}</span>
    </div>`).join('')}</div>
    <h1 id="front-tagline">${esc(settings.tagline)}</h1>
    <p>KIIT Animal and Environmental Welfare Society</p>
    ${admin ? `<div class="actions">${button('Edit tagline','edit-tagline','outline')}</div>` : ''}
    </section>
    <section class="dispatch" aria-labelledby="front-leadership">
      <div class="section-bar"><h2 id="front-leadership">Leadership</h2></div>
      <div class="front-leaders">${settings.leaders.map(leader => `<article class="front-leader">
        <div class="leader-portrait">
          ${leader.has_photo ? `<img src="/api/front-page/leadership/${leader.id}/photo" alt="Portrait of ${esc(leader.name)}"
            width="104" height="104" loading="lazy" decoding="async">` : ''}
          <span class="leader-avatar" role="img" aria-label="Portrait of ${esc(leader.name)} unavailable"${leader.has_photo ? ' hidden' : ''}></span>
        </div>
        <h3>${esc(leader.name)}</h3>
        <p class="leader-designation">${esc(leader.designation || 'Designation pending confirmation')}</p>
        <p class="leader-description">${esc(leader.description)}</p>
        ${admin ? `<div class="actions">${button('Edit card','edit-front-leader:' + leader.id,'outline')}</div>` : ''}
      </article>`).join('')}</div>
    </section>`;
}

function frontPage() {
  const agenda = homeEvents.filter(event => event.status === 'upcoming' && Date.parse(event.starts_at) > Date.now()).slice(0,3);
  return (frontPageSettings ? frontPageIntro(frontPageSettings) : '') + `<div class="spread">
    <section aria-label="Featured stories"><div class="section-bar"><h2>On the Front Page</h2><span class="kicker">From the field</span></div>
    <div class="hero" aria-live="polite">${cover()}</div></section>
    <aside class="sidebar"><div class="section-bar"><h2>Upcoming Events</h2><span class="kicker" aria-hidden="true">✦</span></div>
    ${agenda.map(event => `<article class="agenda"><div class="date"><strong>${day(event.starts_at,'day')}</strong>${day(event.starts_at,'month')}</div>
      <div><h3><a href="#events" data-action="event:${event.id}">${esc(event.title)}</a></h3><p>${esc(event.location)}</p>
      <p>${event.slots} members required</p></div></article>`).join('') || '<p class="empty">Upcoming events will appear here.</p>'}
    <a class="text-link calendar-link" href="#events">View the event calendar →</a>
    <div class="callout"><span class="kicker">Rescue Log</span><h3>Seen an animal in need?</h3><p>Send the team a location and a photo.</p>${button('File a report →','new-report')}</div></aside></div>
    <section class="dispatch"><div class="section-bar"><h2>Latest Dispatches</h2></div>
    <div class="news-grid">${stories.slice(1).map((story, index) => `<article class="news">
       <a href="#story/${index+1}" data-action="story:${index+1}" tabindex="-1" aria-hidden="true">${img(story,'loading="lazy"')}</a>
       <span class="kicker">${story.category}</span><h3><a href="#story/${index+1}" data-action="story:${index+1}">${story.title}</a></h3>
       <p>${story.summary}</p></article>`).join('')}</div></section>
    ${homeNotice ? `<section class="notice-band"><div><span class="eyebrow">On the Noticeboard</span><h2>${esc(homeNotice.title)}</h2></div><a class="text-link" href="#notices">Read the notices →</a></section>` : ''}`;
}

function eventControls(event) {
  if (event.my_checkin) return '<span class="pill">Checked in</span>';
  if (event.my_ticket) return button('View QR ticket','ticket:' + event.id,'outline');
  if (!canEditEvents() || event.status !== 'upcoming') return '';
  if (new Date(event.starts_at) <= new Date()) return '<span class="pill">Registration closed</span>';
  if (event.registered >= event.slots) return '<span class="pill">Event full</span>';
  return button('Register →','register:' + event.id);
}

function eventActions(event, now) {
  const manageable = canEditEvents() && event.status === 'upcoming';
  const editable = manageable && Date.parse(event.starts_at) > now && !event.attended;
  return (editable ? button('Edit event','edit-event:' + event.id,'outline') : '') +
    (manageable ? button('Update status','event-status:' + event.id,'outline') : '') + eventControls(event);
}

function eventStatusBadge(event) {
  return `<span class="pill event-status event-status-${event.status}">${eventStatusName[event.status]}</span>`;
}

async function eventsPage() {
  const events = await api('/events');
  homeEvents = events;
  const now = Date.now();
  const ended = (event) => Date.parse(event.starts_at) + event.hours * 3600000 <= now;
  const rows = (list) => list.map(event => `<article class="entry event-entry"><div>
    <div class="event-labels"><span class="kicker">${esc(event.category)}</span>${eventStatusBadge(event)}</div>
    <h3>${esc(event.title)}</h3><p>${esc(event.description)}</p>
    <dl class="event-facts"><div><dt>Date &amp; time</dt><dd><time datetime="${esc(event.starts_at)}">${esc(when(event.starts_at))}</time></dd></div>
      <div><dt>Venue</dt><dd>${esc(event.location)}</dd></div>
      <div><dt>Members required</dt><dd>${event.slots}</dd></div>
      <div><dt>${event.status === 'completed' ? 'Attended' : 'Registered'}</dt>
      <dd>${event.status === 'completed' ? event.attended : event.registered}</dd></div></dl></div>
    <div class="actions">${event.status === 'completed' ? button('View event &amp; media','gallery:' + event.id,'outline') : ''}
      ${eventActions(event, now)}</div></article>`).join('');
  const scheduled = events.filter(event => event.status === 'upcoming');
  const upcoming = scheduled.filter(event => Date.parse(event.starts_at) > now);
  const inProgress = scheduled.filter(event => Date.parse(event.starts_at) <= now && !ended(event));
  const awaitingStatus = canEditEvents() ? scheduled.filter(ended).reverse() : [];
  const cancelled = events.filter(event => event.status === 'cancelled').reverse();
  const history = events.filter(event => event.status === 'completed').reverse();
  const controls = canEditEvents() ? button('Scan check-in','check-in','outline') + button('Schedule event +','new-event') : '';
  const eventSection = (title,list) => list.length
    ? `<section class="dispatch"><div class="section-bar"><h2>${title}</h2></div><div class="list">${rows(list)}</div></section>` : '';
  return header('Events', 'See the upcoming schedule or browse completed events.', controls) +
    `<section><div class="section-bar"><h2>Upcoming events</h2><button type="button" class="text-link jump-link" data-action="event-history" aria-controls="event-history" aria-expanded="${eventHistoryOpen}">${eventHistoryOpen ? 'Hide Event History ↑' : 'Event History ↓'}</button></div>
      <div class="list">${rows(upcoming) || '<p class="empty">No upcoming events.</p>'}</div></section>` +
    eventSection('In progress',inProgress) + eventSection('Awaiting status',awaitingStatus) + eventSection('Cancelled events',cancelled) +
    `<div id="event-history">${eventHistoryOpen ? `<section class="dispatch" tabindex="-1"><div class="section-bar"><h2>Event history</h2>
      <button type="button" class="text-link jump-link" data-action="event-history" aria-controls="event-history" aria-expanded="true">Hide Event History ↑</button></div>
      <div class="list">${rows(history) || '<p class="empty">Completed events will appear here.</p>'}</div></section>` : ''}</div>`;
}

const positionName = {member:'Member', lead:'Lead', poc:'Point of contact'};
const socialName = {instagram:'Instagram',facebook:'Facebook',linkedin:'LinkedIn',youtube:'YouTube',x:'X'};

function socialLinks() {
  const handles = frontPageSocials.map(({platform,handle,url}) => url
    ? `<a class="social-handle" href="${esc(url)}" target="_blank" rel="noopener noreferrer"
      aria-label="${esc(handle)} on ${socialName[platform]} (opens in a new tab)"><i class="social-camera" aria-hidden="true"></i>${esc(handle)}</a>`
    : `<span class="social-handle">${esc(handle)}</span>`).join('');
  const comparable = url => url.toLowerCase().replace('://www.','://').replace(/\/$/,'');
  const linked = new Set(frontPageSocials.filter(account=>account.url).map(account=>comparable(account.url)));
  return handles + socials.filter(({url})=>!linked.has(comparable(url))).map(({platform,url}) =>
    `<a class="text-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${socialName[platform]} ↗</a>`).join('');
}

async function refreshSocial() {
  [socials,frontPageSocials] = await Promise.all([api('/social'),api('/front-page/social').catch(()=>[])]);
  document.querySelector('#footer-social').innerHTML = socialLinks();
}

function contactCard(member,title) {
  return `<div class="contact-card"><h3>${esc(member.name)}</h3><p class="kicker">${title}</p>
    <p>${member.email ? `<a href="mailto:${esc(member.email)}">${esc(member.email)}</a>` : 'Email not provided'}</p>
    <p>${member.phone ? `<a href="tel:${esc(member.phone.replace(/[^+\d]/g,''))}">${esc(member.phone)}</a>` : 'Phone not provided'}</p>
    <div class="actions">${button(`Event attendance (${member.attended})`,'attendance:' + member.id,'outline')}
    ${member.office && user.role==='admin' ? button('Edit details','directory-contact:' + member.id,'outline') : ''}</div></div>`;
}

async function headPage() {
  if (!user) return gated('Head','Meet the President, Vice President, and domain teams.');
  const directory = await api('/directory');
  const officers = Object.entries(officeName).map(([office,title]) => {
    const member = directory.officers.find(row=>row.office===office);
    return member ? contactCard(member,title) : `<div class="contact-card"><h3>${title}</h3><p class="small-copy">Position open</p></div>`;
  }).join('');
  return header('Head','Society leadership, domain leads, and points of contact.',
    user.role==='admin' ? button('Assign leadership','offices','outline') + button('Add domain +','new-domain') +
      button('Change history','directory-history','outline') : '') +
    `<section><div class="section-bar"><h2>Society leadership</h2></div><div class="leadership-grid">${officers}</div></section>
      <section class="dispatch"><div class="section-bar"><h2>Domains</h2></div><div class="domain-grid">${directory.domains.map(domain =>
        `<article class="domain-card"><header><div><h3>${esc(domain.name)}</h3>${domain.count===null ? '' :
          `<p class="small-copy">${domain.count} ${domain.count===1?'member':'members'}</p>`}</div>
          ${domain.canManage ? button('Manage','domain:' + domain.id,'outline') : ''}</header>
          ${domain.contacts.length ? domain.contacts.map(member=>contactCard(member,positionName[member.position])).join('') :
            '<p class="empty">Lead and points of contact are open.</p>'}</article>`).join('')}</div></section>`;
}

function statusSelect(type,id,current,choices) {
  return `<select data-status="${type}:${id}">${choices.map(status => `<option value="${status}" ${status === current ? 'selected' : ''}>${status[0].toUpperCase()+status.slice(1)}</option>`).join('')}</select>`;
}

async function reportsPage() {
  if (!user) return gated('Rescue Log','File a rescue report or follow up on a rescue.');
  const reports = await api('/rescues');
  visibleRescues = reports;
  const domain = rescueFilter && (await api('/directory')).domains.find(row=>row.id===rescueFilter);
  const rows = domain ? reports.filter(report=>report.domain_id===domain.id) : reports;
  return header('Rescue Log','Record what happened and what you contributed. Your domain lead can review the report.',
    button('File rescue report +','new-report') + (user.role==='admin' ? button('Donation settings','edit-donation','outline') : '')) +
    (domain ? `<div class="filter-bar"><span>${esc(domain.name)} reports</span>${button('Show all visible reports','clear-rescues','outline')}</div>` : '') +
    `<div class="list">${rows.map(report => `<article class="entry"><div>
    <span class="kicker">${esc(report.domain_name)} · ${esc(when(report.occurred_at))}</span>
    <h2>${esc(report.title)}</h2><p>${esc(report.location)} · Filed by ${esc(report.reporter)}</p></div>
    <div class="actions"><span class="pill">${esc(report.status)}</span>${button('View report','rescue:' + report.id,'outline')}</div>
    </article>`).join('') || '<p class="empty">No rescue reports to show.</p>'}</div>`;
}

function activityChart(title, rows, metric) {
  const max = Math.max(1,...rows.map(row=>row[metric]));
  return `<section class="chart"><h3>${title}</h3>${rows.map(row=>`<div class="bar">
    <span>${esc(row.title)}</span><meter aria-label="${esc(row.title)}" max="${max}" value="${row[metric]}">${row[metric]}</meter>
    <strong>${row[metric]}</strong></div>`).join('') || '<p class="small-copy">Activity appears after the first check-in.</p>'}</section>`;
}

async function dashboardPage() {
  if (!user) return gated('Dashboard','See society activity and domain membership.');
  const [data, activity] = await Promise.all([api('/society-dashboard'),api('/dashboard')]);
  const controls = (user.role==='admin' ? button('Manage roles','roles','outline') : '') +
    (data.canEditSocial ? button('Edit social links','edit-social','outline') +
      (frontPageSocials.length ? button('Edit social handles','edit-front-social','outline') : '') : '');
  const scope = data.domains.find(domain=>domain.id===data.scopeDomain);
  const reported = key => data.reported?.[key]!=null ? ' · Reported' : '';
  return header('Dashboard',scope ? `${esc(scope.name)} activity and membership.` : 'Society activity and domain membership.',controls) +
    `<div class="stats"><div class="stat"><strong>${data.events}</strong><span>${scope ? 'Completed events attended' : 'Events held'}${reported('events')}</span></div>
      <div class="stat"><strong>${data.members}</strong><span>Total members${reported('members')}</span></div>
      <div class="stat"><strong>${data.rescues}</strong><span>Rescue reports${reported('rescues')}</span>
      <p class="small-copy">${data.resolved} completed in the Rescue Log</p></div></div>
    <section class="dispatch"><div class="section-bar"><h2>Members by domain</h2></div>
      <ul class="domain-counts">${data.domains.map(domain=>`<li><div><strong>${esc(domain.name)}</strong>
      <p class="small-copy">${domain.members} ${domain.members===1?'member':'members'}</p></div>
      ${domain.canManage ? `<div class="actions">${button('Manage members','domain:' + domain.id,'outline')}
        ${button('Review rescues','domain-rescues:' + domain.id,'outline')}
        ${button('Update domain totals','domain-metrics:' + domain.id,'outline')}</div>` : ''}</li>`).join('')}</ul></section>
    <section class="dispatch"><div class="section-bar"><h2>Social handles</h2></div>
      ${socials.length || frontPageSocials.length ? `<div class="social-links">${socialLinks()}</div>` : '<p class="small-copy">Social links have not been added yet.</p>'}</section>
    <section class="dispatch"><div class="section-bar"><h2>Volunteer activity</h2></div>
      <p class="small-copy">${activity.hours} volunteer hours · ${activity.attendance} recorded check-ins</p>
      ${activityChart('Volunteer hours by event',activity.turnout,'hours')}${activityChart('Event turnout',activity.turnout,'attendance')}</section>`;
}

async function noticesPage() {
  const [notices,prefs] = await Promise.all([api('/notices'),user ? api('/notices/subscription') : {subscribed:false}]);
  const controls = button(prefs.subscribed ? 'Unsubscribe from email' : 'Subscribe by email',`subscribe:${!prefs.subscribed}`,'outline') +
    (isTeam() ? button('Publish notice +','new-notice') : '');
  return header('Notices','Announcements from the KAEWS team.',controls) +
    (user && !mailReady ? '<p class="small-copy">Email preferences are saved. Delivery activates when the mail provider is configured.</p>' : '') +
    `<div class="list">${notices.map(notice => `<article class="entry"><div><span class="kicker">Society notice · ${esc(notice.created_at.slice(0,10))}</span>
      <h2>${esc(notice.title)}</h2><p>${esc(notice.body)}</p>
      ${notice.meet_url ? `<p class="switch"><a class="text-link" href="${esc(notice.meet_url)}" target="_blank" rel="noopener noreferrer">Join Google Meet ↗</a></p>` : ''}</div></article>`).join('') || '<p class="empty">No notices yet.</p>'}</div>`;
}

function pageSkeleton(page) {
  const card = '<div class="skeleton skeleton-card"></div>';
  if (page === 'home') {
    return `<div class="loading-layout loading-home" aria-hidden="true"><div class="skeleton-brand">
      <div class="skeleton-logos"><span class="skeleton"></span><span class="skeleton"></span></div>
      <span class="skeleton skeleton-title"></span><span class="skeleton skeleton-line"></span></div>
      <div class="skeleton-grid">${card.repeat(3)}</div></div>`;
  }
  const row = '<div class="skeleton-row"><span class="skeleton skeleton-heading"></span><span class="skeleton skeleton-line"></span></div>';
  return `<div class="page loading-layout" aria-hidden="true">
    <div class="skeleton-header"><span class="skeleton skeleton-title"></span><span class="skeleton skeleton-line"></span></div>
    ${['dashboard','tasks'].includes(page) ? `<div class="skeleton-grid">${card.repeat(3)}</div>` : ''}
    <div class="list">${row.repeat(3)}</div></div>`;
}

async function render(moveFocus = false) {
  const revision = ++rendering;
  const page = pages.includes(section()) ? section() : 'home';
  const initial = !main.dataset.page;
  const changedPage = main.dataset.page !== page;
  const awaitingPage = changedPage || main.inert;
  const navLinks = document.querySelectorAll('nav a');
  let currentLabel = 'section';
  clearTimeout(loadingTimer);
  linkAccount();
  navLinks.forEach(link => {
    const current = link.hash === '#' + page;
    link.classList.toggle('active',current);
    if (current) {
      link.setAttribute('aria-current','page');
      currentLabel = link.textContent.trim();
    } else link.removeAttribute('aria-current');
  });
  if (awaitingPage) {
    main.inert = true;
    main.setAttribute('aria-busy','true');
    const showSkeleton = () => {
      if (revision !== rendering) return;
      main.innerHTML = pageSkeleton(page);
      loadingStatus.textContent = `Loading ${currentLabel}…`;
      if (moveFocus) scrollToTarget(0);
    };
    if (initial) showSkeleton();
    else loadingTimer = setTimeout(showSkeleton,140);
  }
  let content;
  try {
    if (page === 'home') {
      const [events,notices,settings] = await Promise.all([api('/events'),api('/notices'),api('/front-page').catch(()=>null)]);
      if (revision !== rendering) return;
      homeEvents = events;
      homeNotice = notices[0];
      frontPageSettings = settings;
      content = frontPage();
    } else {
      const views = {events:eventsPage,tasks:headPage,reports:reportsPage,dashboard:dashboardPage,forms:formsPage,notices:noticesPage};
      content = await views[page]();
    }
  } catch (failure) {
    content = header('Couldn’t load this section',esc(failure.message),button('Try again','reload','outline'));
  }
  if (revision !== rendering) return;
  clearTimeout(loadingTimer);
  const enter = changedPage ? ' page-enter' : '';
  main.innerHTML = page === 'home' ? `<div class="home-view${enter}">${content}</div>` : `<section class="page${enter}">${content}</section>`;
  main.dataset.page = page;
  main.inert = false;
  main.removeAttribute('aria-busy');
  loadingStatus.textContent = '';
  if (moveFocus) {
    main.focus({preventScroll:true});
    scrollToTarget(0);
  }
}

function modal(title, content) {
  stopCamera();
  dialog.innerHTML = `<button type="button" class="close" aria-label="Close dialog" data-action="close">×</button><h2 id="dialog-title">${title}</h2>${content}`;
  if (!dialog.open) {
    dialog.showModal();
    document.documentElement.classList.add('dialog-open');
    lenis?.stop();
  }
}

function textField(label,name,type='text',extra='',value='') {
  return `<label>${label}<input name="${name}" type="${type}" required ${extra} value="${esc(value)}"></label>`;
}

function longField(label,name,max=3000,value='') {
  return `<label>${label}<textarea name="${name}" required maxlength="${max}">${esc(value)}</textarea></label>`;
}

function selectField(label,name,choices,selected) {
  return `<label>${label}<select name="${name}">${choices.map(([value,title]) => `<option value="${esc(value)}"${value===selected ? ' selected' : ''}>${esc(title)}</option>`).join('')}</select></label>`;
}

function form(title,fields,submit,handler,extra = '',after = '',keepOpen = false) {
  modal(title,`${extra}<form class="form">${fields}<p class="error" role="alert"></p><button class="btn" type="submit">${submit}</button></form>${after}`);
  const element = dialog.querySelector('form');
  element.addEventListener('invalid',event => {
    const details = event.target.closest('details');
    if (details) details.open = true;
  },true);
  element.addEventListener('submit',async event => {
    event.preventDefault();
    const submitButton = element.querySelector('[type=submit]');
    submitButton.disabled = true;
    const error = element.querySelector('.error');
    error.textContent = '';
    try {
      const data = Object.fromEntries(new FormData(element));
      const result = await handler(data);
      if (!keepOpen && dialog.contains(element)) dialog.close();
      if (result) flash(result);
      await render();
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      submitButton.disabled = false;
    }
  });
}

function requireSignIn(action) {
  if (user) return true;
  afterLogin = action;
  loginForm();
  return false;
}

async function signedIn(result) {
  user = result.user;
  const next = afterLogin;
  afterLogin = null;
  dialog.close();
  await refreshRecruitment().catch(() => {});
  await render();
  if (next) await act(next);
  return `Signed in as ${user.name}.`;
}

function loginForm(signup = false) {
  const action = signup ? 'signup' : 'login';
  const inputs = (signup ? textField('Name','name','text','autocomplete="name" minlength="2" maxlength="90"') : '') +
    textField('Email','email','email','autocomplete="username" maxlength="254"') +
    textField('Password','password','password',`minlength="10" maxlength="128" autocomplete="${signup ? 'new-password' : 'current-password'}"`);
  form(signup ? 'Join as a volunteer' : 'Volunteer login', inputs, signup ? 'Create account →' : 'Sign in →',
    async data => signedIn(await api('/auth/' + action,'POST',data)), '',
    `<div class="switch"><button type="button" data-action="${signup ? 'show-login' : 'signup'}">${signup ? 'Use an existing account' : 'Create a volunteer account'}</button></div>` +
    (!signup && demo ? '<div class="demo"><p>Explore with a demo account</p><div class="actions"><button type="button" data-action="demo:volunteer">Volunteer</button><button type="button" data-action="demo:core">Vice President</button><button type="button" data-action="demo:admin">President</button></div><p class="error" role="alert"></p></div>' : ''));
}

function photoData(file) {
  if (!file?.size) return Promise.resolve(null);
  if (file.size > 3_000_000) return Promise.reject(new Error('Choose a photo under 3 MB.'));
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The photo couldn’t be read.'));
    reader.readAsDataURL(file);
  });
}

function istDate(value) {
  return new Date(value + '+05:30').toISOString();
}

function dateInput(title,name) {
  return textField(title,name,'datetime-local');
}

function eventForm(event) {
  const start = event ? new Date(Date.parse(event.starts_at) + 330 * 60000).toISOString() : '';
  const fields = textField('Event name','title','text','maxlength="200"',event?.title) +
    longField('Description (what will happen)','description',3000,event?.description) +
    textField('Venue','location','text','maxlength="200"',event?.location) +
    `<div class="form-pair">${textField('Date (IST)','event_date','date','',start.slice(0,10))}
      ${textField('Time (IST)','event_time','time','',start.slice(11,16))}</div>` +
    textField('Number of members required','slots','number',`min="${Math.max(1,event?.registered || 0)}" max="1000"`,event?.slots) +
    '<p class="small-copy">Status · Upcoming</p>' +
    `<details class="event-settings"><summary>Category and duration</summary><div class="form-pair">
      ${textField('Category','category','text','maxlength="60"',event?.category || 'Society event')}
      ${textField('Duration (hours)','hours','number','min=".25" max="24" step="any"',event?.hours || 1)}</div></details>`;
  return form(event ? 'Edit event' : 'Schedule an event', fields, event ? 'Save changes →' : 'Schedule event →',
    async ({event_date,event_time,...data}) => {
      await api(event ? `/events/${event.id}` : '/events', event ? 'PATCH' : 'POST',
        {...data,starts_at:istDate(event_date + 'T' + event_time)});
      return event ? 'Event updated.' : 'Event scheduled.';
    }, event?.registered ? `<p class="small-copy">${event.registered} already registered. Their slots and tickets will be kept.</p>` : '');
}

function showTicket(id) {
  const event = homeEvents.find(row => row.id === Number(id));
  const ticket = authTicket?.id === id ? authTicket.ticket : event?.my_ticket;
  modal('Your event ticket',`<p>${esc(event?.title || 'Volunteer registration')}</p>
    <p class="small-copy">Show this QR code to a coordinator at check-in.</p>
    <img class="qr" src="/api/events/${Number(id)}/qr" alt="QR code for your registered event">
    <p class="code">${esc(ticket)}</p>`);
}

async function openCamera(buttonElement) {
  if (!navigator.mediaDevices?.getUserMedia) {
    flash('Camera scanning is unavailable in this browser. Use the ticket code.');
    return;
  }
  buttonElement.disabled = true;
  const panel = dialog.querySelector('.camera');
  const video = panel.querySelector('video');
  let stream;
  let active = true;
  stopCamera = () => {
    active = false;
    stream?.getTracks().forEach(track => track.stop());
    panel.hidden = true;
  };
  try {
    await import('/vendor/jsQR.js');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d',{willReadFrequently:true});
    stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if (!active) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    panel.hidden = false;
    video.srcObject = stream;
    await video.play();
    while (active) {
      if (video.videoWidth && video.videoHeight) {
        const ratio = Math.min(1, 640 / Math.max(video.videoWidth,video.videoHeight));
        canvas.width = Math.round(video.videoWidth * ratio);
        canvas.height = Math.round(video.videoHeight * ratio);
        context.drawImage(video,0,0,canvas.width,canvas.height);
      }
      const frame = context.getImageData(0,0,canvas.width,canvas.height);
      const ticket = window.jsQR(frame.data,frame.width,frame.height,{inversionAttempts:'dontInvert'});
      if (ticket && /^[\w-]{11}$/.test(ticket.data) && active) {
        stopCamera();
        dialog.querySelector('[name=ticket]').value = ticket.data;
        dialog.querySelector('form').requestSubmit();
        break;
      }
      await new Promise(resolve => setTimeout(resolve,180));
    }
  } catch {
    stopCamera();
    flash('Camera scanning couldn’t start. Enter the ticket code instead.');
  } finally { buttonElement.disabled = false; }
}

async function eventGallery(id) {
  const event = homeEvents.find(row=>row.id===id);
  const items = await api(`/events/${id}/media`);
  const base = `/api/events/${id}/media`;
  modal(esc(event.title), `<div class="event-labels"><span class="kicker">${esc(when(event.starts_at))} · ${esc(event.location)}</span>${eventStatusBadge(event)}</div>
    <p class="article-body switch">${esc(event.description)}</p><p class="small-copy switch">${event.attended} attended · ${event.registered} registered</p>
    <h3>Event media</h3><div class="gallery">${items.map(item=>`<figure>${item.mime.startsWith('video/')
      ? `<video controls playsinline preload="metadata" aria-label="${esc(item.filename)}" src="${base}/${item.id}"></video>`
      : `<a href="${base}/${item.id}" target="_blank" rel="noopener"><img src="${base}/${item.id}" loading="lazy" alt="${esc(item.filename)}"></a>`}
      <figcaption>${esc(item.filename)}</figcaption></figure>`).join('') || '<p class="small-copy">No media has been added.</p>'}</div>
    ${canEditEvents() ? `<form class="form media-form"><label class="drop-zone">Drop photos, GIFs, or videos here, or choose files
      <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"></label>
      <p class="small-copy">Published in public event history. Photos and GIFs up to 8 MB. Videos up to 24 MB.</p>
      <p class="selection small-copy" aria-live="polite"></p><p class="error" role="alert"></p>
      <button class="btn" type="submit" disabled>Upload media</button></form>` : ''}`);
  const element = dialog.querySelector('.media-form');
  if (!element) return;
  const input = element.querySelector('[type=file]');
  const drop = element.querySelector('.drop-zone');
  const submit = element.querySelector('[type=submit]');
  const message = element.querySelector('.selection');
  const errorBox = element.querySelector('.error');
  let selected = [];
  let uploading = false;
  const selectFiles = (files) => {
    if (uploading) return;
    selected = Array.from(files);
    message.textContent = selected.map(file=>file.name).join(', ');
    submit.disabled = !selected.length;
    errorBox.textContent = '';
  };
  input.addEventListener('change',()=>selectFiles(input.files));
  drop.addEventListener('dragover',event=>{event.preventDefault(); if (!uploading) drop.classList.add('dragging');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));
  drop.addEventListener('drop',event=>{
    event.preventDefault();
    drop.classList.remove('dragging');
    selectFiles(event.dataTransfer.files);
  });
  element.addEventListener('submit',async event=>{
    event.preventDefault();
    if (uploading || !selected.length) return;
    uploading = true;
    input.disabled = true;
    submit.disabled = true;
    errorBox.textContent = '';
    const failures = [];
    let added = 0;
    const commonTypes = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',mp4:'video/mp4',webm:'video/webm'};
    for (const file of selected) {
      try {
        const mime = file.type || commonTypes[file.name.split('.').pop().toLowerCase()];
        if (!mime) throw new Error('Unsupported file type.');
        const result = await fetch(base + '?filename=' + encodeURIComponent(file.name), {
          method:'POST',headers:{'Content-Type':mime},body:file
        });
        if (!result.ok) throw new Error((await result.json()).error);
        added++;
      } catch (error) { failures.push(`${file.name} (${error.message})`); }
    }
    if (dialog.open && dialog.contains(element)) {
      if (added) {
        await eventGallery(id);
        flash(`${added} ${added===1?'file':'files'} added.`);
        if (failures.length) dialog.querySelector('.media-form .error').textContent = failures.join(' · ');
      } else {
        errorBox.textContent = failures.join(' · ');
        uploading = false;
        input.disabled = false;
        submit.disabled = false;
      }
    }
  });
}

function rescueForm() {
  return form('File a rescue report',textField('Report title','title','text','maxlength="200"') +
    textField('Place or landmark','location','text','maxlength="200"') +
    `<div class="form-pair">${textField('Date (IST)','rescue_date','date')}${textField('Time (IST)','rescue_time','time')}</div>` +
    longField('Rescue description','description',4000) + longField('What did you contribute?','contribution') +
    '<label>Photos (up to four, 3 MB each)<input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp"></label>',
  'Submit report →',async ({rescue_date,rescue_time,...fields}) => {
    const files = Array.from(dialog.querySelector('[name=photos]').files);
    if (files.length>4) throw new Error('Add up to four photos.');
    await api('/rescues','POST',{title:fields.title,location:fields.location,description:fields.description,
      contribution:fields.contribution,occurred_at:istDate(rescue_date+'T'+rescue_time),photos:await Promise.all(files.map(photoData))});
    rescueFilter = null;
    if (section() !== 'reports') location.hash = 'reports';
    return 'Rescue report submitted.';
  });
}

function rescueReport(id) {
  const report = visibleRescues.find(row=>row.id===id);
  if (!report) return;
  const photos = report.legacy_photo ? [0,...report.photos] : report.photos;
  modal(esc(report.title),`<p class="kicker">${esc(report.domain_name)} · ${esc(report.status)}</p>
    <dl class="rescue-meta"><div><dt>Date and time</dt><dd>${esc(when(report.occurred_at))}</dd></div>
    <div><dt>Place</dt><dd>${esc(report.location)}</dd></div><div><dt>Reported by</dt><dd>${esc(report.reporter)}</dd></div></dl>
    <h3>What happened</h3><p class="article-body">${esc(report.description)}</p>
    ${report.contribution ? `<h3>Contribution</h3><p class="article-body">${esc(report.contribution)}</p>` : ''}
    ${photos.length ? `<h3>Photos</h3><div class="gallery">${photos.map((photo,i)=>
      `<figure><a href="/api/rescues/${id}/photos/${photo}" target="_blank" rel="noopener"><img src="/api/rescues/${id}/photos/${photo}" alt="Rescue photo ${i+1}" loading="lazy"></a></figure>`).join('')}</div>` : ''}
    ${report.donationEnabled ? `<details class="event-settings switch"><summary>Donate to this rescue case</summary>
      <img class="qr" src="/api/rescues/${id}/donation-qr" alt="UPI donation QR for rescue case ${id}" loading="lazy">
      <p class="small-copy">Payments are not verified automatically.</p></details>` : ''}
    ${report.canManage ? `<label class="form-label">Update status${statusSelect('rescues',id,report.status,['submitted','in progress','completed'])}</label>` : ''}`);
}

async function manageDomain(id) {
  const [directory,members] = await Promise.all([api('/directory'),api(`/domains/${id}/members`)]);
  const domain = directory.domains.find(row=>row.id===id);
  const onTeam = members.filter(member=>member.domain_id===id);
  modal(esc(domain.name),`<p class="small-copy">${domain.count} ${domain.count===1?'member':'members'}</p>
    <div class="actions switch">${button(directory.canAssign?'Assign member or position':'Manage points of contact','domain-position:' + id)}
    ${button('Rename domain','edit-domain:' + id,'outline')}
    ${button('Change history','directory-history:' + id,'outline')}
    ${button('Review rescues','domain-rescues:' + id,'outline')}</div>
    <ul class="roster">${onTeam.map(member=>`<li><div><strong>${esc(member.name)}</strong><p class="small-copy">${positionName[member.position]}</p></div>
    <div class="actions">${button(`Attendance (${member.attended})`,'attendance:' + member.id,'outline')}
    ${!member.office || user.role==='admin' || member.id===user.id ? button('Edit contact','domain-contact:' + id + ':' + member.id,'outline') : ''}</div></li>`).join('') || '<li class="small-copy">No members assigned.</li>'}</ul>`);
}

async function domainPosition(id) {
  const [directory,members] = await Promise.all([api('/directory'),api(`/domains/${id}/members`)]);
  const domain = directory.domains.find(row=>row.id===id);
  const candidates = directory.canAssign ? members : members.filter(member=>member.position!=='lead');
  if (!candidates.length) return modal('Manage points of contact','<p>Add members to this domain before assigning points of contact.</p>');
  const options = candidates.map(member=>[member.id,member.name + ' · ' + directory.domains.find(row=>row.id===member.domain_id).name]);
  const positions = Object.entries(positionName).filter(([position])=>directory.canAssign || position!=='lead');
  form('Assign in ' + esc(domain.name),selectField('Member','member',options) + selectField('Domain position','position',positions),
    'Save position →',async data => {
      await api(`/domains/${id}/members/${Number(data.member)}`,'PUT',{position:data.position});
      await manageDomain(id);
      return 'Domain updated.';
    }, directory.canAssign ? '<p class="small-copy">Moving a member changes their primary domain. Assigning a new lead replaces the current lead.</p>' : '');
  const select = dialog.querySelector('[name=member]');
  const position = dialog.querySelector('[name=position]');
  const updatePosition = () => {
    const member = candidates.find(row=>row.id===Number(select.value));
    position.value = member.domain_id===id ? member.position : 'member';
  };
  select.addEventListener('change',updatePosition);
  updatePosition();
}

function contactForm(member,domain) {
  return form('Edit contact details',
    textField('Name','name','text','minlength="2" maxlength="90"',member.name) +
    `<label>Phone number<input name="phone" type="tel" maxlength="30" value="${esc(member.phone)}"></label>
      <label class="checkbox"><input type="checkbox" name="show_phone"${member.show_phone ? ' checked' : ''}> Show phone in the directory</label>
      <label>Directory email<input name="email" type="email" maxlength="254" value="${esc(member.email)}"></label>
      <label class="checkbox"><input type="checkbox" name="show_email"${member.show_email ? ' checked' : ''}> Show email in the directory</label>`,
    'Save contact →',async data => {
      await api('/directory/contacts/' + member.id,'PATCH',{...data,show_phone:data.show_phone==='on',show_email:data.show_email==='on'});
      if (member.id===user.id) ({user}=await api('/session'));
      if (domain) await manageDomain(domain);
      return 'Contact details saved.';
    }, '<p class="small-copy">Contact details for leaders and points of contact are visible to signed-in members.</p>');
}

function editSocial() {
  const fields = Object.entries(socialName).map(([platform,title])=>
    `<label>${title} profile URL<input type="url" name="${platform}" maxlength="500" value="${esc(socials.find(item=>item.platform===platform)?.url)}"></label>`).join('');
  return form('Edit social links',fields,'Save links →',async data => {
    await api('/social','PUT',data);
    await refreshSocial();
    return 'Social links updated.';
  },'<p class="small-copy">Use full HTTPS profile links. Leave a field blank to hide that platform.</p>');
}

function editTagline() {
  if (!frontPageSettings) return;
  return form('Edit front-page tagline',
    textField('Tagline','tagline','text','maxlength="140"',frontPageSettings.tagline),
    'Save tagline →',async data=>{
      await api('/front-page/settings','PATCH',data);
      return 'Tagline updated.';
    });
}

async function portraitData(file) {
  if (file.size > 12_000_000) throw new Error('Choose a portrait smaller than 12 MB.');
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG, or WebP portrait.');
  const image = await createImageBitmap(file);
  try {
    const size = Math.min(image.width,image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(512,size);
    canvas.getContext('2d').drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,canvas.width,canvas.height);
    const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.86));
    if (!blob) throw new Error('This portrait could not be prepared.');
    return photoData(blob);
  } finally { image.close(); }
}

function editFrontLeader(id) {
  const leader = frontPageSettings?.leaders.find(item=>item.id===id);
  if (!leader) return;
  return form('Edit leadership card',
    textField('Name','name','text','maxlength="120"',leader.name) +
    `<label>Designation<input name="designation" maxlength="160" value="${esc(leader.designation)}"></label>` +
    longField('Description','description',2400,leader.description) +
    '<label>Portrait (JPEG, PNG or WebP)<input name="portrait" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
    (leader.has_photo ? '<label class="checkbox"><input name="remove_photo" type="checkbox"> Remove current portrait</label>' : ''),
    'Save card →',async ({portrait,remove_photo,...data})=>{
      if (portrait?.size) data.photo = await portraitData(portrait);
      else if (remove_photo) data.photo = null;
      await api('/front-page/leadership/' + id,'PATCH',data);
      return 'Leadership card updated.';
    }, '<p class="small-copy">Leave the designation blank while it is pending confirmation.</p>');
}

function chooseFrontSocial() {
  modal('Edit social handles',`<ul class="roster">${frontPageSocials.map(account=>`<li><div>
    <strong>${esc(account.handle)}</strong><p class="small-copy">${socialName[account.platform] || 'Platform pending confirmation'}</p>
    </div>${button('Edit handle','edit-front-social-account:' + account.id,'outline')}</li>`).join('')}</ul>`);
}

function editFrontSocial(id) {
  const account = frontPageSocials.find(item=>item.id===id);
  if (!account) return;
  return form('Edit social handle',textField('Handle','handle','text','maxlength="31"',account.handle) +
    selectField('Platform','platform',[['','Unconfirmed'],['instagram','Instagram']],account.platform || ''),
    'Save handle →',async data=>{
      await api('/front-page/social/' + id,'PATCH',{...data,platform:data.platform || null});
      await refreshSocial();
      return 'Social handle updated.';
    }, '<p class="small-copy">Select Instagram only after confirming the account. Unconfirmed handles are shown as plain text.</p>');
}

const formTypeName = {recruitment:'Recruitment',event:'Event registration',feedback:'Feedback',other:'Other'};
const audienceName = {public:'Everyone',members:'Signed-in members',volunteer:'Volunteers',core:'Core members',admin:'Admins',lead:'Domain leads'};

async function audienceField(label,chosen) {
  const {domains} = await api('/audiences');
  const options = Object.entries(audienceName).concat(domains.map(domain=>['domain:'+domain.id,domain.name+' domain']));
  return selectField(label,'audience',options,chosen);
}

async function formsPage() {
  const {forms,canManage} = await api('/forms');
  googleForms = forms;
  return header('Forms','Recruitment, event registration, and feedback forms.',
    canManage ? button('Add Google Form +','new-google-form') : '') +
    `<div class="list">${forms.map(item=>`<article class="entry"><div>
      <span class="kicker">${formTypeName[item.type]}</span><h2>${esc(item.title)}</h2>
      <p>Opens ${esc(when(item.opens_at))}</p><p>Closes ${esc(when(item.closes_at))}</p>${canManage && audienceName[item.audience]
        ? `<p class="small-copy">${audienceName[item.audience]}</p>` : ''}</div><div class="actions">
      <span class="pill">${item.state}</span>
      ${item.state==='open' && item.url ? `<a class="btn outline" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Open form ↗</a>` : ''}
      ${canManage ? button('Edit form','edit-google-form:'+item.id,'outline') : ''}
      </div></article>`).join('') || '<p class="empty">No forms are available.</p>'}</div>`;
}

async function googleForm(item) {
  const local = value => value ? new Date(Date.parse(value)+330*60000).toISOString().slice(0,16) : '';
  const audience = await audienceField('Who can access it?',item?.audience || 'public');
  return form(item ? 'Edit Google Form' : 'Add a Google Form',
    textField('Title','title','text','minlength="2" maxlength="200"',item?.title) +
    selectField('Type','type',Object.entries(formTypeName),item?.type) +
    textField('Google Forms link','url','url','maxlength="500"',item?.url) +
    `<div class="form-pair">${textField('Opens (IST)','opens_at','datetime-local','',local(item?.opens_at))}
      ${textField('Closes (IST)','closes_at','datetime-local','',local(item?.closes_at))}</div>` + audience,
    'Save form →',async data=>{
      await api(item ? '/forms/'+item.id : '/forms',item ? 'PATCH' : 'POST',
        {...data,opens_at:istDate(data.opens_at),closes_at:istDate(data.closes_at)});
      await refreshRecruitment().catch(() => {});
      return 'Form saved.';
    });
}

async function refreshRecruitment() {
  const revision = ++recruitmentRevision;
  clearTimeout(recruitmentTimer);
  const banner = document.querySelector('#recruitment-banner');
  banner.hidden = true;
  banner.innerHTML = '';
  const {recruitment} = await api('/recruitment');
  if (revision!==recruitmentRevision || !recruitment) return;
  const opens = Date.parse(recruitment.opens_at);
  const closes = Date.parse(recruitment.closes_at);
  if (closes <= Date.now()) return;
  banner.innerHTML = `<div><span class="kicker">Recruitment</span><strong>${esc(recruitment.title)}</strong></div>
    <p class="recruitment-time"></p><a class="btn outline" href="#forms">View forms →</a>`;
  banner.hidden = false;
  const label = banner.querySelector('.recruitment-time');
  let isOpen = Date.now() >= opens;
  const tick = () => {
    const now = Date.now();
    if (now >= closes) {
      refreshRecruitment().catch(() => {});
      if (section()==='forms') render();
      return;
    }
    const open = now>=opens;
    if (open!==isOpen && section()==='forms') render();
    isOpen = open;
    const seconds = Math.max(0,Math.ceil(((open ? closes : opens)-now)/1000));
    const duration = `${Math.floor(seconds/86400)}d ${Math.floor(seconds%86400/3600)}h ${Math.floor(seconds%3600/60)}m ${seconds%60}s`;
    label.textContent = `${open ? 'Closes in' : 'Opens in'} ${duration}`;
    recruitmentTimer = setTimeout(tick,1000);
  };
  tick();
}

async function domainForm(id) {
  const {domains} = await api('/directory');
  const domain = id ? domains.find(row=>row.id===id) : null;
  if (id && !domain) return;
  return form(domain ? 'Rename domain' : 'Add a domain',textField('Domain name','name','text','minlength="2" maxlength="80"',domain?.name),
    'Save domain →',async data=>{
      await api(domain ? '/domains/'+domain.id : '/domains',domain ? 'PATCH' : 'POST',data);
      if (domain) await manageDomain(domain.id);
      return 'Domain saved.';
    });
}

async function directoryHistory(id) {
  const rows = await api('/directory/history'+(id ? '/'+id : ''));
  return modal('Directory change history',`<ul class="roster attendance-list">${rows.map(row=>`<li><div>
    <strong>${esc(row.summary)}</strong><p class="small-copy">${esc(row.actor)} · ${esc(when(row.created_at.replace(' ','T')+'Z'))}</p>
    </div></li>`).join('') || '<li class="small-copy">No recorded changes yet.</li>'}</ul>`);
}

async function editDomainMetrics(id) {
  const {domain,actual,reported} = await api('/domains/'+id+'/metrics');
  const names = {events:'Completed events attended',members:'Members',rescues:'Rescue reports'};
  const fields = Object.entries(names).map(([key,title])=>`<label>${title}
    <input name="${key}" type="number" min="0" max="1000000" value="${esc(reported[key])}" placeholder="${actual[key]}"></label>`).join('');
  return form('Update ' + esc(domain.name) + ' totals',fields,'Save totals →',async data=>{
    await api('/domains/'+id+'/metrics','PUT',data);
    return 'Domain totals saved.';
  },'<p class="small-copy">Entered totals are labelled Reported. Leave a field blank to use the count from KAEWS records.</p>');
}

async function editDonation() {
  const settings = await api('/donation-settings');
  return form('Rescue donation settings',
    `<label>UPI ID<input name="upi_id" type="text" maxlength="100" value="${esc(settings.upi_id)}" placeholder="name@provider"></label>` +
    textField('Payee name','payee','text','maxlength="100"',settings.payee),
    'Save donation settings →',async data=>{
      await api('/donation-settings','PUT',data);
      return 'Donation settings saved.';
    },'<p class="small-copy">Leave the UPI ID empty to hide donation QR codes. Payments are not verified automatically.</p>');
}

async function act(action, element) {
  const [name, value, extra] = action.split(':');
  if (name === 'close') return dialog.close();
  if (name === 'login') {
    if (!user) return loginForm();
    return modal('Volunteer account',`<p>${esc(user.name)} · ${memberTitle(user)}</p>
      <p class="small-copy">${esc(user.email)}</p><div class="actions switch">${button('Edit my contact','my-contact','outline')}${button('Sign out','logout','outline')}</div>`);
  }
  if (name === 'show-login' || name === 'signup') return loginForm(name === 'signup');
  if (name === 'logout') {
    await api('/auth/logout','POST');
    user = null;
    authTicket = null;
    afterLogin = null;
    rescueFilter = null;
    dialog.close();
    await refreshRecruitment().catch(() => {});
    await render();
    return flash('Signed out.');
  }
  if (name === 'demo') {
    const options = dialog.querySelector('.demo');
    options.querySelectorAll('button').forEach(button => {button.disabled = true;});
    try {
      return flash(await signedIn(await api('/auth/login','POST',{
        email:value + '@kaews.test',password:'Chronicle-demo-24'
      })));
    } catch (failure) {
      options.querySelector('.error').textContent = failure.message;
    } finally { options.querySelectorAll('button').forEach(button => {button.disabled = false;}); }
    return;
  }
  if (name === 'reload') return render();
  if (name === 'previous' || name === 'next') {
    slide = (slide + (name === 'previous' ? stories.length - 1 : 1)) % stories.length;
    main.querySelector('.hero').innerHTML = cover();
    main.querySelector(`[data-action="${name}"]`).focus({preventScroll:true});
    return;
  }
  if (name === 'story') {
    const story = stories[Number(value)];
    if (!story) return;
    return modal(story.title,`${img(story,'class="article-img"')}<p class="article-body">${story.body}</p>`);
  }
  if (name === 'event') {
    const event = homeEvents.find(row => row.id === Number(value));
    if (!event) return;
    return modal(esc(event.title),`<div class="event-labels"><span class="kicker">${esc(when(event.starts_at))} · ${esc(event.location)}</span>${eventStatusBadge(event)}</div>
      <p class="switch">${esc(event.description)}</p><div class="actions switch">${eventActions(event, Date.now())}</div>`);
  }
  if (name === 'ticket') return showTicket(value);
  if (name === 'register') {
    if (!canEditEvents()) return;
    if (element) element.disabled = true;
    try {
      const {ticket} = await api('/events/' + Number(value) + '/register','POST');
      authTicket = {id:value,ticket};
      await render();
      showTicket(value);
      return flash('Your volunteer slot is reserved.');
    } finally { if (element) element.disabled = false; }
  }
  if (name === 'camera') return openCamera(element);
  if (name === 'subscribe') {
    if (!requireSignIn(action)) return;
    const {subscribed} = await api('/notices/subscription','POST',{subscribe:value === 'true'});
    await render();
    return flash(subscribed ? 'Subscribed to notice emails.' : 'Unsubscribed from notice emails.');
  }
  if (name === 'new-report') {
    if (requireSignIn(action)) return rescueForm();
    return;
  }
  if (name === 'event-history') {
    eventHistoryOpen = !eventHistoryOpen;
    await render();
    const history = document.querySelector('#event-history section');
    if (history) {
      history.focus({preventScroll:true});
      scrollToTarget(history);
    } else main.querySelector('[data-action=event-history]').focus();
    return;
  }
  if (name === 'gallery') return eventGallery(Number(value));
  if (name === 'rescue') return rescueReport(Number(value));
  if (name === 'domain') return manageDomain(Number(value));
  if (name === 'domain-position') return domainPosition(Number(value));
  if (name === 'new-domain') return domainForm();
  if (name === 'edit-domain') return domainForm(Number(value));
  if (name === 'directory-history') return directoryHistory(Number(value));
  if (name === 'domain-metrics') return editDomainMetrics(Number(value));
  if (name === 'domain-contact') return contactForm(await api('/directory/contacts/'+Number(extra)),Number(value));
  if (name === 'directory-contact') return contactForm(await api('/directory/contacts/'+Number(value)));
  if (name === 'my-contact') return contactForm(await api('/directory/me'));
  if (name === 'edit-donation') return editDonation();
  if (name === 'new-google-form') return googleForm();
  if (name === 'edit-google-form') {
    const item = googleForms.find(row=>row.id===Number(value));
    if (item) return googleForm(item);
  }
  if (name === 'attendance') {
    const {name,events} = await api('/directory/attendance/' + Number(value));
    return modal(esc(name) + ' · Event attendance',`<ul class="roster attendance-list">${events.map(event=>
      `<li><div><strong>${esc(event.title)}</strong><p class="small-copy">Checked in ${esc(when(event.checked_in_at))}</p></div></li>`).join('') ||
      '<li class="small-copy">No recorded check-ins.</li>'}</ul>`);
  }
  if (name === 'domain-rescues' || name === 'clear-rescues') {
    rescueFilter = name === 'domain-rescues' ? Number(value) : null;
    if (dialog.open) dialog.close();
    if (section() === 'reports') await render(true);
    else location.hash = 'reports';
    return;
  }
  if (name === 'edit-social') return editSocial();
  if (user?.role === 'admin') {
    if (name === 'edit-tagline') return editTagline();
    if (name === 'edit-front-leader') return editFrontLeader(Number(value));
    if (name === 'edit-front-social') return chooseFrontSocial();
    if (name === 'edit-front-social-account') return editFrontSocial(Number(value));
  }
  if (name === 'new-event' && canEditEvents()) return eventForm();
  if (name === 'edit-event' && canEditEvents()) {
    const event = homeEvents.find(row => row.id === Number(value));
    if (event) return eventForm(event);
  }
  if (name === 'event-status' && canEditEvents()) {
    const event = homeEvents.find(row=>row.id===Number(value));
    if (!event || event.status !== 'upcoming') return;
    return form('Update event status',
      selectField('Status','status',[['','Choose a status'],['completed','Completed'],['cancelled','Cancelled']]),
      'Save status →',async data => {
        if (!data.status) throw new Error('Choose Completed or Cancelled.');
        await api('/events/' + event.id + '/status','PATCH',data);
        return data.status === 'completed' ? 'Event completed. Open Event History to view its gallery.' : 'Event cancelled.';
      },`<p>${esc(event.title)}</p>`);
  }
  if (name === 'new-notice') {
    const audience = await audienceField('Target audience','public');
    return form('Publish a notice',
      textField('Headline','title','text','maxlength="200"') + longField('Announcement','body',5000) + audience +
      '<label>Google Meet link (optional)<input name="meet_url" type="url" maxlength="500"></label>',
      'Publish notice →',async data => {
        await api('/notices','POST',data);
        return 'Notice published.';
      });
  }
  if (name === 'check-in' && canEditEvents()) return form('Event check-in',
    textField('Ticket code','ticket','text','minlength="11" maxlength="11" autocomplete="off" autocapitalize="none"'),
    'Check in →',async data => {
      const result = await api('/events/check-in','POST',data);
      dialog.querySelector('.check-result').textContent = result.name + ' · ' + result.event + (result.already ? ' · Already checked in' : ' · Checked in');
      dialog.querySelector('[name=ticket]').value = '';
      return null;
    },`<p class="small-copy">Scan the volunteer’s QR code or enter the code printed below it.</p>
       <div class="actions switch">${button('Open camera','camera','outline')}</div>
       <div class="camera" hidden><video playsinline muted aria-label="QR check-in camera"></video></div>`,
    '<p class="check-result switch" role="status"></p>',true);
  if (name === 'roles') {
    const members = (await api('/members')).filter(member => member.id !== user.id);
    if (!members.length) return modal('Manage member roles','<p>Roles can be assigned after another member creates an account.</p>');
    return form('Manage member roles',selectField('Member','member',members.map(member => [member.id,`${member.name} · ${roleName[member.role]}`])) +
      selectField('New role','role',Object.entries(roleName).reverse()),
      'Save role →',async data => {
        await api('/members/' + Number(data.member),'PATCH',{role:data.role});
        return 'Role updated.';
      });
  }
  if (name === 'offices') {
    const members = (await api('/members')).filter(member=>member.role==='admin');
    form('Assign leadership',selectField('Member','member',members.map(member => [member.id,`${member.name} · ${memberTitle(member)}`])) +
      selectField('Leadership position','office',[['','No leadership position'],...Object.entries(officeName)]),
      'Save position →',async data => {
        await api('/members/' + Number(data.member) + '/office','PATCH',{office:data.office || null});
        ({user} = await api('/session'));
        return 'Leadership updated.';
      }, '<p class="small-copy">Each position has one holder. Use Manage roles to make a member an Admin before assigning a position.</p>');
    const member = dialog.querySelector('[name=member]');
    const position = dialog.querySelector('[name=office]');
    const showPosition = () => {
      position.value = members.find(row => row.id === Number(member.value)).office || '';
    };
    member.addEventListener('change', showPosition);
    showPosition();
  }
}

main.addEventListener('error',event=>{
  const image = event.target;
  if (!image.matches?.('.front-logo img, .leader-portrait img')) return;
  image.hidden = true;
  image.nextElementSibling.hidden = false;
},true);

document.addEventListener('click',async event => {
  const target = event.target.closest('[data-action],#account');
  if (!target) return;
  event.preventDefault();
  try { await act(target.dataset.action || 'login',target); }
  catch (failure) { flash(failure.message); }
});
document.addEventListener('change',async event => {
  if (!event.target.dataset.status) return;
  const [type,id] = event.target.dataset.status.split(':');
  event.target.disabled = true;
  try {
    await api(`/${type}/${id}`,'PATCH',{status:event.target.value});
    flash('Status updated.');
    await render();
    if (dialog.open && dialog.contains(event.target) && type==='rescues') rescueReport(Number(id));
  } catch (failure) {
    flash(failure.message);
    await render();
  } finally { event.target.disabled = false; }
});
dialog.addEventListener('close',() => {
  stopCamera();
  if (!dialog.open) {
    document.documentElement.classList.remove('dialog-open');
    lenis?.start();
  }
  if (!user) afterLogin = null;
});
window.addEventListener('hashchange',async () => {
  if (section() === 'story') return act('story:' + location.hash.split('/')[1]);
  if (section() === 'login') return act('login');
  if (section() !== 'events') eventHistoryOpen = false;
  await render(true);
});

if (motionPreference.addEventListener) motionPreference.addEventListener('change',configureScrolling);
else motionPreference.addListener(configureScrolling);
configureScrolling();

try {
  const result = await api('/session');
  ({user,demo,mailReady} = result);
} catch (error) { flash(error.message); }
await Promise.allSettled([refreshSocial(),refreshRecruitment()]);
await render();
if (section() === 'story') await act('story:' + location.hash.split('/')[1]);
if (section() === 'login') await act('login');
