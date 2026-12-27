-- One example of every kind of event and directory entry, on top of `npm run seed`.
-- Safe to run again: it rebuilds only events whose id starts with "sample-mix-" and moves their dates to today.
-- Edits made to those events in the portal are lost when it runs again. No other events are deleted.
begin;

create or replace function pg_temp.at(day int, clock time) returns timestamptz language sql as
  $$ select (((now() at time zone 'America/New_York')::date + day) + clock) at time zone 'America/New_York' $$;
create or replace function pg_temp.links(variadic names text[]) returns jsonb language sql as $$
  select jsonb_build_object('socialUrl', 'https://' || case names[1] when 'website' then 'example.com' when 'x' then 'x.com' else 'www.' || names[1] || '.com' end || '/',
    'socialLinks', jsonb_agg(jsonb_build_object('platform', n, 'url', 'https://' || case n when 'website' then 'example.com' when 'x' then 'x.com' else 'www.' || n || '.com' end || '/') order by o))
  from unnest(names) with ordinality u(n, o) $$;
create or replace function pg_temp.photo(name text, alt text, caption text, home boolean default false) returns jsonb language sql as
  $$ select jsonb_build_object('src', '/images/' || name || '-1200.webp', 'alt', alt, 'caption', caption, 'home', home) $$;

-- Existing directory entries, each with a different mix of picture, description and links.
update public.hosts h set data = (h.data - v.drop) || v.add from (values
  ('Third Spæce', '{}'::text[], '{"socialUrl":"https://www.instagram.com/thirdspaece/","socialLinks":[{"platform":"instagram","url":"https://www.instagram.com/thirdspaece/"},{"platform":"tiktok","url":"https://www.tiktok.com/@thirdspaece"},{"platform":"linkedin","url":"https://www.linkedin.com/company/third-spaece/"},{"platform":"website","url":"https://thirdspaece.com/"}]}'::jsonb),
  ('Porchlight Club', '{}', '{"logo":"/images/cafe-friends-560.webp","focus":"50% 35%","zoom":1.6}'::jsonb || pg_temp.links('instagram','facebook')),
  ('Next Step DMV', '{}', pg_temp.links('linkedin','youtube','website')),
  ('Build Guild', '{}', '{"logo":"/images/hackathon-560.webp","fit":"contain"}'::jsonb || pg_temp.links('x','website')),
  ('Ink Circle', '{socialUrl,socialLinks}', '{}'),
  ('Table Twelve', '{bio}', pg_temp.links('instagram')),
  ('Parkside Club', '{}', '{"logo":"/images/evening-courtyard-560.webp","focus":"40% 50%","zoom":2}'::jsonb || pg_temp.links('facebook','instagram','threads'))
) v(k, drop, add) where h.seed_key = v.k;

update public.vendors d set data = (d.data - v.drop) || v.add from (values
  ('Daybreak Coffee', '{}'::text[], '{"logo":"/images/coffee-meetup-560.webp","focus":"50% 80%","zoom":2.4}'::jsonb || pg_temp.links('instagram','tiktok','website')),
  ('Byte Bites', '{socialUrl,socialLinks}', '{}'),
  ('Cider & Co', '{bio}', pg_temp.links('instagram','facebook')),
  ('Paper Finch', '{}', '{"logo":"/images/workshop-560.webp","fit":"contain"}'::jsonb || pg_temp.links('instagram','website')),
  ('Juniper Snacks', '{}', '{"bio":"Snack vendor in the DMV area serving small bites, sweets and cold drinks at community events. The team bakes everything the same morning and labels each tray with its ingredients, so guests with allergies can choose without asking. They bring vegetarian, halal and gluten-free options to every gathering, along with a big batch of lemonade in summer and spiced tea in winter. For larger events they can also set up a small table where guests decorate their own cookies."}'::jsonb)
) v(k, drop, add) where d.seed_key = v.k;

update public.speakers s set data = s.data || v.add from (values
  ('Maya Ellis', pg_temp.links('instagram','linkedin')), ('Sam Noor', pg_temp.links('x','youtube','linkedin','website')),
  ('Nina Brooks', pg_temp.links('website')), ('Claire West', pg_temp.links('instagram','threads'))
) v(k, add) where s.seed_key = v.k;

update public.venues p set data = (p.data - v.drop) || v.add from (values
  ('Elm Café, Washington, DC', '{}'::text[], '{"street":"100 Example Street NW","zip":"20001","region":"Shaw","logo":"/images/coffee-and-laughs-560.webp","focus":"50% 50%","zoom":1.4}'::jsonb || pg_temp.links('instagram','website')),
  ('Northline Commons, Arlington, VA', '{}', '{"street":"200 Example Boulevard","suite":"Suite 300","zip":"22201","region":"Clarendon","logo":"/images/networking-night-560.webp"}'::jsonb || pg_temp.links('linkedin')),
  ('Canal Studio, Bethesda, MD', '{}', '{"region":"Downtown"}'),
  ('Lantern House, Silver Spring, MD', '{}', '{"logo":"/images/fireside-chat-560.webp","fit":"contain"}'),
  ('Maple Hall, Rockville, MD', '{bio}', '{}')
) v(k, drop, add) where p.seed_key = v.k;

-- New entries for the cases nothing covered: a bare name, everything filled in, a long name, and one nobody uses.
insert into public.hosts(seed_key, data) values
  ('sample-mix-long-host', jsonb_build_object('name','Commonwealth Neighbors Association of Greater Northern Virginia','logo','/images/string-lights-560.webp','focus','50% 40%','zoom',1.8,
    'bio','Volunteer association in Northern Virginia that connects neighborhood groups, libraries and small businesses through shared events. It began as a mailing list between three apartment buildings and now helps more than a dozen groups borrow chairs, find rooms and share the work of hosting. Members meet every month to plan the season, welcome new volunteers and match people who have an idea with someone who has already tried it. Anyone who lives, works or studies nearby is welcome to take part.')
    || pg_temp.links('website','instagram','facebook','linkedin','tiktok','youtube','x','threads')),
  ('sample-mix-bare-host', '{"name":"Saturday Supper Club"}')
on conflict (seed_key) do update set data = excluded.data;
insert into public.vendors(seed_key, data) values
  ('sample-mix-bare-vendor', '{"name":"Cedar & Salt"}'),
  ('sample-mix-unused-vendor', '{"name":"Golden Hour Prints","bio":"Photo booth vendor in the DMV area printing keepsakes for guests at evening events.","logo":"/images/laughing-560.webp","focus":"49% 25%","zoom":2}'::jsonb || pg_temp.links('instagram'))
on conflict (seed_key) do update set data = excluded.data;
insert into public.collaborators(seed_key, data) values
  ('sample-mix-bare-collaborator', '{"name":"Corner Library Friends"}'),
  ('sample-mix-logo-collaborator', '{"name":"DMV Volunteer Corps","bio":"Volunteer group in the DMV area that helps community events with setup, welcoming guests and cleanup.","logo":"/images/friends-at-the-table-560.webp","focus":"67% 30%","zoom":2}')
on conflict (seed_key) do update set data = excluded.data;
insert into public.speakers(seed_key, data) values
  ('sample-mix-long-speaker', '{"name":"Dr. Josephine Adeyemi-Whitfield","portrait":"/images/career-chat-560.webp","focus":"30% 30%","zoom":2.6,"bio":"Urban planner and author who studies how libraries, parks and corner shops become places where people feel at home. She has spent fifteen years working with towns across the Mid-Atlantic to turn unused rooms and empty lots into spaces that neighbors run themselves, and she teaches a yearly course on the subject."}'::jsonb
    || pg_temp.links('website','linkedin','x','youtube','instagram')),
  ('sample-mix-contain-speaker', '{"name":"Ravi Shah","portrait":"/images/networking-night-560.webp","fit":"contain","bio":"Community organizer who starts running clubs."}')
on conflict (seed_key) do update set data = excluded.data;
insert into public.venues(seed_key, data) values
  ('sample-mix-full-venue', '{"name":"Harbor Room","region":"The Wharf","street":"300 Example Avenue SW","suite":"Floor 2","city":"Washington","state":"DC","zip":"20024","country":"USA","bio":"Waterfront room in Washington, DC with a stage, a kitchen and space for up to 120 guests.","logo":"/images/string-lights-560.webp","focus":"50% 40%","zoom":1.5}'::jsonb || pg_temp.links('instagram','facebook','website')),
  ('sample-mix-bare-venue', '{"name":"Union Table","city":"Philadelphia","state":"PA"}'),
  ('sample-mix-unused-venue', '{"name":"Meridian Loft","city":"Hyattsville","state":"MD","bio":"Bright loft in Hyattsville, MD for classes and small exhibitions."}')
on conflict (seed_key) do update set data = excluded.data;

-- Past events that already exist, so recap, photos, agenda and what to expect appear in every mix.
update public.events set recap = description, description = 'SAMPLE — Come have coffee with neighbors, trade local recommendations and meet someone new. Maya Ellis and Sam Noor will help every table get started.',
  "whatToExpect" = E'Arrive any time in the first fifteen minutes.\nCoffee and tea are free.\nComing on your own is normal here, and a host will introduce you.'
  where id = 'sample-past-1' and recap is null;
update public.events set recap = description, description = 'SAMPLE — Bring one piece of work in progress and leave with a clear next step. Designers, writers and students are all welcome.'
  where id = 'sample-past-2' and recap is null;
update public.events set recap = description, description = 'SAMPLE — Bring a favorite board game or learn a new one. Tables switch halfway, so everyone meets.' where id = 'sample-past-4' and recap is null;
update public.events set recap = description, description = 'SAMPLE — Build something small with a new team in one afternoon.', agenda = null,
  "whatToExpect" = 'Bring a laptop if you have one. Teams form when you arrive, and no coding experience is needed.' where id = 'sample-past-5' and recap is null;
update public.events set agenda = '[[0,"Founder introductions","Two sentences each: what you are making and who it is for."],[25,"Small-group conversations"],[65,"Requests and offers","Ask for one thing and offer one thing."]]' where id = 'sample-past-7';
update public.events set photo = 'evening-courtyard', summary = null, agenda = null where id = 'sample-past-8';
delete from public.event_people where event_id = 'sample-past-8' or (event_id = 'sample-past-7' and speaker_id is not null) or (event_id = 'sample-past-6' and vendor_id is not null);
update public.events set "whatToExpect" = E'Name tags at the door.\nSmall groups of four or five.\nLight snacks and cider.', reminders = '{1440,60}' where id = 'sample-upcoming-2';
insert into public.event_people(event_id, position, collaborator_id, collaborator_role)
  select v.e, v.n, c.id, v.r from (values ('sample-past-1',1,'Newcomers Network DMV','Welcome Table'), ('sample-past-4',1,'Open Mic Society',null),
    ('sample-upcoming-2',1,'DMV Volunteer Corps','Volunteers'), ('sample-upcoming-2',2,'Corner Library Friends',null)) v(e, n, name, r)
  join public.collaborators c on c.data->>'name' = v.name on conflict do nothing;
insert into public.event_galleries(event_id, photos) values
  ('sample-past-1', jsonb_build_array(pg_temp.photo('coffee-meetup','Four people laughing together over coffee by a café window','The window table, ten minutes in'),
    pg_temp.photo('cafe-friends','Friends catching up over coffee','Old friends and new ones'), pg_temp.photo('coffee-and-laughs','A lively conversation in a café',''), pg_temp.photo('laughing','A guest laughing in the warm evening light',''))),
  ('sample-past-3', jsonb_build_array(pg_temp.photo('career-chat','A relaxed conversation about careers','Rehearsing an interview answer'))),
  ('sample-past-4', jsonb_build_array(pg_temp.photo('friends-at-the-table','Friends sharing a table and a laugh','Second round of the guessing game'), pg_temp.photo('fireside-chat','Guests gathered for a fireside conversation','')))
on conflict (event_id) do update set photos = excluded.photos;
select public.sync_listing(id) from public.events where id in ('sample-past-1','sample-past-4','sample-past-6','sample-past-7','sample-past-8','sample-upcoming-2');

-- Keep these IDs and photos in step with `designs` in EventPoster.tsx, which draws their posters.
-- New events. `people` lists names, and `venue` is a venue name or null for a typed address.
delete from public.events where id like 'sample-mix-%';
create or replace function pg_temp.mix(target text, e jsonb) returns void language plpgsql as $$
declare k text; live boolean := coalesce((e->>'published')::boolean, false);
begin
  insert into public.events(id,title,location,description,summary,"whatToExpect",recap,photo,url,"start","end","timeZone","allDay",days,agenda,"registrationClosed","locationHidden",area,reminders,crop)
  values (target, e->>'title', '', coalesce(e->>'description',''), e->>'summary', e->>'whatToExpect', e->>'recap', e->>'photo', coalesce(e->>'url',''),
    (e->>'start')::timestamptz, (e->>'end')::timestamptz, coalesce(e->>'timeZone','America/New_York'), false, nullif(e->'days','null'), nullif(e->'agenda','null'),
    coalesce((e->>'closed')::boolean,false), coalesce((e->>'hidden')::boolean,false), coalesce((e->>'area')::boolean,false),
    array(select value::int from jsonb_array_elements_text(coalesce(e->'reminders','[]'))), nullif(e->'crop','null'));
  insert into public.event_places(event_id,venue_id,address,label)
    values (target, (select id from public.venues where data->>'name' = e->>'venue' limit 1), coalesce(e->'address','{}'), coalesce(e->>'label',''));
  foreach k in array array['host','vendor','speaker','collaborator'] loop
    execute format('insert into public.event_people(event_id,position,%1$I) select $1, o, (select id from public.%2$I where data->>''name'' = n limit 1)
      from jsonb_array_elements_text(coalesce($2,''[]'')) with ordinality u(n,o)', k || '_id', k || 's') using target, e->(k || 's');
  end loop;
  update public.event_people p set collaborator_role = e->'roles'->>(c.data->>'name') from public.collaborators c where p.event_id = target and c.id = p.collaborator_id;
  if e ? 'gallery' then insert into public.event_galleries values (target, e->'gallery'); end if;
  perform public.sync_listing(target);
  update public.events set published = live, publish_at = (e->>'publish_at')::timestamptz where id = target;
end $$;

select pg_temp.mix('sample-mix-ongoing', jsonb_build_object('title','Weekend Repair Café','published',true,'venue','Harbor Room','photo','workshop','url','https://luma.com/',
  'summary','Two days of fixing things together instead of throwing them away.','description','SAMPLE — Bring a lamp, a jacket or a wobbly chair and repair it with someone who knows how. Come for an hour or stay both days.',
  'whatToExpect',E'Tools and materials are provided.\nChildren are welcome with an adult.','start',pg_temp.at(0,'09:00'),'end',pg_temp.at(1,'21:00'),
  'days',jsonb_build_array(jsonb_build_object('start',pg_temp.at(0,'09:00'),'end',pg_temp.at(0,'21:00')),jsonb_build_object('start',pg_temp.at(1,'09:00'),'end',pg_temp.at(1,'21:00'))),
  'agenda','[[0,"Doors open"],[240,"Sewing table","Sign up at the front."],[1440,"Doors open"],[1680,"Lamps and small electronics"]]'::jsonb,
  'hosts','["Open Sketch"]'::jsonb,'vendors','["Paper Finch","Cedar & Salt"]'::jsonb,'speakers','["Nina Brooks"]'::jsonb,'collaborators','["Riverside Arts Collective"]'::jsonb,'roles','{"Riverside Arts Collective":"Programming"}'::jsonb));

select pg_temp.mix('sample-mix-upcoming-full', jsonb_build_object('title','Neighborhood Winter Festival','published',true,'venue','Harbor Room','photo','string-lights','url','https://luma.com/','reminders','[1440,60]'::jsonb,
  'crop','{"fill":true,"x":50,"y":40,"zoom":1.2}'::jsonb,
  'summary','Music, food and conversation by the water, with something for every age.','description',E'SAMPLE — Our biggest gathering of the season brings hosts, vendors, speakers and performers together in one room.\n\nCome for the talks, stay for the open mic, and leave with a list of places to be next month.',
  'whatToExpect',E'Doors open thirty minutes early.\nHalal, vegetarian and gluten-free food.\nStep-free entrance and an elevator to the second floor.\nA quiet room if you need a break.','start',pg_temp.at(19,'16:00'),'end',pg_temp.at(19,'21:00'),
  'agenda','[[0,"Welcome and food","Vendor tables open for the whole evening."],[45,"Talk: places that feel like home"],[90,"Meet the groups","Find a club, a class or a team to volunteer with."],[180,"Open mic"],[270,"Closing and thank you"]]'::jsonb,
  'hosts','["Third Spæce","Commonwealth Neighbors Association of Greater Northern Virginia","Porchlight Club","Saturday Supper Club"]'::jsonb,
  'vendors','["Daybreak Coffee","Marigold Bakery","Copper Kettle Tea","Juniper Snacks","Cedar & Salt"]'::jsonb,'speakers','["Dr. Josephine Adeyemi-Whitfield","Maya Ellis","Ravi Shah"]'::jsonb,
  'collaborators','["Open Mic Society","DMV Volunteer Corps","Corner Library Friends"]'::jsonb,'roles','{"Open Mic Society":"Performances","DMV Volunteer Corps":"Volunteers"}'::jsonb));

select pg_temp.mix('sample-mix-upcoming-days', jsonb_build_object('title','Weekend Design Retreat','published',true,'venue','Canal Studio','hidden',true,'label','Address shared after you register','photo','hackathon','url','https://luma.com/',
  'summary','Two days to start and finish one small project.','description','SAMPLE — Spend a weekend working beside other people. Saturday is for ideas and first drafts, and Sunday is for finishing and showing.',
  'start',pg_temp.at(28,'10:00'),'end',pg_temp.at(29,'16:00'),'days',jsonb_build_array(jsonb_build_object('start',pg_temp.at(28,'10:00'),'end',pg_temp.at(28,'17:00')),jsonb_build_object('start',pg_temp.at(29,'11:00'),'end',pg_temp.at(29,'16:00'))),
  'agenda','[[0,"Breakfast and introductions"],[60,"First drafts"],[1500,"Finish and polish"],[1680,"Show and tell","Five minutes each."]]'::jsonb,'hosts','["Build Guild"]'::jsonb,'speakers','["Sam Noor"]'::jsonb));

select pg_temp.mix('sample-mix-upcoming-area', jsonb_build_object('title','An Unhurried Evening of Storytelling, Tea and Good Company for People Who Are New to the City','published',true,'venue','Elm Café','hidden',true,'area',true,'photo','fireside-chat','url','https://luma.com/',
  'description','SAMPLE — Bring a short story about arriving somewhere new, or come to listen.','start',pg_temp.at(33,'18:30'),'end',pg_temp.at(33,'20:30'),'collaborators','["Newcomers Network DMV"]'::jsonb));

select pg_temp.mix('sample-mix-upcoming-minimal', jsonb_build_object('title','Park Cleanup','photo','evening-courtyard','published',true,'address','{"name":"Riverside Park","city":"Pittsburgh","state":"PA"}'::jsonb,
  'description','SAMPLE — Meet at the main gate. Gloves and bags are provided.','start',pg_temp.at(40,'09:00'),'end',pg_temp.at(40,'11:00')));

select pg_temp.mix('sample-mix-upcoming-online', jsonb_build_object('title','Online Resume Review','published',true,'address','{"name":"Online"}'::jsonb,'timeZone','America/Los_Angeles','photo','career-chat','url','https://example.com/register',
  'summary','Twenty minutes of friendly feedback from home.','description','SAMPLE — Send your resume ahead of time and talk it through with Imani Reed on a video call. The link arrives by email.',
  'whatToExpect','A camera is optional.','start',pg_temp.at(46,'20:00'),'end',pg_temp.at(46,'21:30'),'hosts','["Next Step DMV"]'::jsonb,'speakers','["Imani Reed"]'::jsonb));

select pg_temp.mix('sample-mix-scheduled-full', jsonb_build_object('title','Spring Community Market','published',true,'publish_at',pg_temp.at(45,'09:00'),'venue','Foundry Hall','photo','evening-courtyard','url','https://luma.com/','reminders','[2880,60]'::jsonb,
  'summary','Local makers, food and live music under one roof.','description','SAMPLE — Browse tables from makers across the DMV and stay for an afternoon of music.','whatToExpect','Free entry. Most vendors take cards.','start',pg_temp.at(70,'11:00'),'end',pg_temp.at(70,'16:00'),
  'agenda','[[0,"Market opens"],[120,"Live music"],[240,"Last call"]]'::jsonb,'hosts','["Third Spæce","Lamplight Social Club"]'::jsonb,'vendors','["Side Street Records","Marigold Bakery","Paper Finch"]'::jsonb,
  'collaborators','["Riverside Arts Collective","Open Mic Society"]'::jsonb,'roles','{"Open Mic Society":"Live Music"}'::jsonb));
select pg_temp.mix('sample-mix-scheduled-minimal', jsonb_build_object('title','Early Morning Walk','photo','coffee-and-laughs','published',true,'publish_at',pg_temp.at(50,'08:00'),'venue','Union Table','description','SAMPLE — An easy walk before work.','start',pg_temp.at(64,'07:00'),'end',pg_temp.at(64,'08:00')));

select pg_temp.mix('sample-mix-draft-empty', '{"title":"Book Swap","photo":"laughing"}');
select pg_temp.mix('sample-mix-draft-unfinished', jsonb_build_object('title','Two-Day Language Exchange','description','SAMPLE — Practice a language with a partner, then swap.','photo','cafe-friends','start',pg_temp.at(55,'10:00'),
  'days',jsonb_build_array(jsonb_build_object('date',(pg_temp.at(55,'10:00') at time zone 'America/New_York')::date,'start','10:00','end',''),jsonb_build_object('date','','start','','end','')),'hosts','["Lamplight Social Club"]'::jsonb));
select pg_temp.mix('sample-mix-draft-ready', jsonb_build_object('title','Beginner Pottery Night','venue','The Annex','photo','workshop','url','https://luma.com/','summary','Make your first bowl.','description','SAMPLE — Ready to publish. A relaxed introduction to hand building with clay.',
  'whatToExpect','Wear clothes that can get dusty.','start',pg_temp.at(52,'18:00'),'end',pg_temp.at(52,'20:00'),'agenda','[[0,"Demonstration"],[30,"Make your own"],[105,"Clean up together"]]'::jsonb,'hosts','["Open Sketch"]'::jsonb,'vendors','["Copper Kettle Tea"]'::jsonb));
select pg_temp.mix('sample-mix-draft-past', jsonb_build_object('title','Trivia Night','photo','friends-at-the-table','venue','Maple Hall','description','SAMPLE — A draft whose date passed before it was published.','start',pg_temp.at(-12,'19:00'),'end',pg_temp.at(-12,'21:00')));

select pg_temp.mix('sample-mix-past-full', jsonb_build_object('title','Fall Ideas Weekend','published',true,'venue','Northline Commons','photo','networking-night','url','https://luma.com/','summary','Two days of talks, tables and new friends.',
  'description','SAMPLE — A weekend for people with an idea and people who like to help.','whatToExpect','Come for one day or both.','closed',true,
  'recap',E'SAMPLE — Friday’s first table was still talking when the lights went down, so Saturday opened with the same question: what would you start if you had three people to help?\n\nBy lunch there were nine answers on the wall. A tool library, a walking group for new parents and a monthly repair table all found their first volunteers before the afternoon break.\n\nThe weekend closed with each group naming one next step and one date. Two of them have already met again.',
  'start',pg_temp.at(-36,'10:00'),'end',pg_temp.at(-35,'17:00'),'days',jsonb_build_array(jsonb_build_object('start',pg_temp.at(-36,'10:00'),'end',pg_temp.at(-36,'18:00')),jsonb_build_object('start',pg_temp.at(-35,'10:00'),'end',pg_temp.at(-35,'17:00'))),
  'agenda','[[0,"Welcome"],[60,"Idea tables","Move whenever you like."],[1440,"Second-day coffee"],[1740,"Next steps"]]'::jsonb,
  'hosts','["Third Spæce","First Draft"]'::jsonb,'vendors','["Daybreak Coffee","Cider & Co"]'::jsonb,'speakers','["Dr. Josephine Adeyemi-Whitfield","Theo Lane"]'::jsonb,'collaborators','["DMV Volunteer Corps","Newcomers Network DMV"]'::jsonb,'roles','{"DMV Volunteer Corps":"Setup and Welcome"}'::jsonb,
  'gallery',jsonb_build_array(pg_temp.photo('networking-night','Guests talking in small groups at an evening gathering','Friday evening'),pg_temp.photo('workshop','A facilitator sharing ideas with a small workshop group','The idea tables'),pg_temp.photo('hackathon','A team working on a project together',''),
    pg_temp.photo('career-chat','A relaxed conversation about careers','Finding the first volunteers'),pg_temp.photo('string-lights','An outdoor gathering under string lights',''),pg_temp.photo('evening-courtyard','People talking at tables in a courtyard','Lunch outside'),
    pg_temp.photo('friends-at-the-table','Friends sharing a table and a laugh',''),pg_temp.photo('laughing','A guest laughing in the warm evening light','One last story'))));

select pg_temp.mix('sample-mix-archived-full', jsonb_build_object('title','Summer Rooftop Social','published',true,'venue','The Annex','photo','string-lights','summary','A warm evening above the city.','description','SAMPLE — An archived event with every section filled in.','whatToExpect','Bring a light jacket.',
  'recap','SAMPLE — The rain held off until the last song, and nobody left before it.','start',pg_temp.at(-150,'18:00'),'end',pg_temp.at(-150,'21:00'),'agenda','[[0,"Arrivals"],[60,"Sunset toast"]]'::jsonb,'hosts','["Lamplight Social Club"]'::jsonb,'vendors','["Cider & Co"]'::jsonb,'speakers','["Claire West"]'::jsonb,
  'collaborators','["Open Mic Society"]'::jsonb,'gallery',jsonb_build_array(pg_temp.photo('string-lights','An outdoor gathering under string lights','Just after sunset'))));

-- Third Spæce hosts every event, always first.
update public.event_people p set position = p.position + 1 where host_id is not null
  and not exists (select from public.event_people f join public.hosts h on h.id = f.host_id where f.event_id = p.event_id and h.data->>'name' = 'Third Spæce');
insert into public.event_people(event_id, position, host_id)
  select e.id, 0, h.id from public.events e, public.hosts h where h.data->>'name' = 'Third Spæce'
  and not exists (select from public.event_people f where f.event_id = e.id and f.host_id = h.id);
-- Saving the host again rebuilds the public listing of every event, archived ones included.
update public.hosts set data = data where data->>'name' = 'Third Spæce';
update public.events set photo = 'coffee-and-laughs' where title = 'Sample: Social Menus' and photo is null;

update public.events set archived_at = now() where id = 'sample-mix-archived-full';

-- Guests in every status, reusing the made-up people on the first sample event.
insert into public.event_attendees(id,event_id,luma_guest_id,luma_status,luma_checked_in_at,manual_checked_in_at,manual_added,imported,edits)
  select gen_random_uuid(), t.id, replace(a.luma_guest_id,'sample-upcoming-1',t.id), a.luma_status,
    case when t.live and a.luma_checked_in_at is not null then now() - interval '2 hours' end, case when t.live and a.manual_checked_in_at is not null then now() - interval '1 hour' end, a.manual_added, a.imported, a.edits
  from public.event_attendees a, (values ('sample-mix-ongoing',true),('sample-mix-upcoming-full',false)) t(id,live) where a.event_id = 'sample-upcoming-1';
insert into public.event_attendees(id,event_id,luma_guest_id,luma_status,imported) values
  (gen_random_uuid(),'sample-mix-ongoing','sample-mix-session','session','{"displayName":"Lena Ortiz","email":"sample.guest41@example.com"}'),
  (gen_random_uuid(),'sample-mix-ongoing','sample-mix-gone','not_listed','{"displayName":"Marcus Bell","email":"sample.guest42@example.com","company":"Bell Design","jobTitle":"Illustrator"}');

-- Templates: one with every section and two days, and one without the team’s note.
insert into public.templates(data) select jsonb_build_object('name', v.name) || v.note || jsonb_build_object('event', t.data->'event' || v.add)
  from public.templates t, (values
    ('Two-Day Workshop', '{"summary":"A weekend format with a different agenda each day."}'::jsonb, '{"title":"Weekend Workshop","description":"SAMPLE — A weekend workshop with a shared project. Replace this with the details.","photo":"hackathon","summary":"Two days to learn and make something.","whatToExpect":"Lunch is provided on both days.","days":[{"date":"","start":"10:00","end":"17:00"},{"date":"","start":"11:00","end":"16:00"}],"agenda":[[0,"Introductions"],[60,"First session"],[1440,"Second session"],[1620,"Show and tell"]]}'::jsonb),
    ('Quick Social', '{}', '{"title":"Community Social","description":"SAMPLE — A casual gathering with no set program.","summary":"","photo":null,"agenda":[],"reminders":[],"address":{}}')
  ) v(name, note, add) where t.data->>'name' = 'Portfolio Workshop' on conflict (unique_name) do nothing;

-- The first homepage spot is pinned. The other two stay automatic.
insert into public.featured(position, event_id) values (1, 'sample-mix-upcoming-full') on conflict do nothing;
commit;
