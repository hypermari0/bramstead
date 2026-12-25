-- The opening state of Bramstead.
-- Generated from src/lib/sim/seed.ts by `npm run db:seed:generate`. Do not edit by hand.
-- Running it twice is harmless: rows that already exist are left alone.

begin;

insert into public.locations
  (id, name, short_name, trade, description, produces, market_goods, map_x, map_y, links)
values
  ('colliery', 'Bramstead Colliery', 'Colliery', 'Coal', 'Three shafts and a gin-horse on the north hill. The seam is good, the water is worse, and every fire in the town depends on it.', 'coal', array['coal']::text[], 185, 150, '[{"to":"foundry","kind":"canal"},{"to":"tavern","kind":"road"}]'::jsonb),
  ('foundry', 'The Foundry & Ironworks', 'Foundry', 'Iron', 'One blast furnace, two forges and a casting floor. It eats coal day and night and turns out rails, pans and loom frames.', 'iron', array['iron']::text[], 520, 120, '[{"to":"colliery","kind":"canal"},{"to":"wharf","kind":"canal"},{"to":"exchange","kind":"road"}]'::jsonb),
  ('mill', 'The Cotton Mill', 'Cotton Mill', 'Cotton cloth', 'Four storeys of spinning frames beside the cut. It needs iron for its machinery and coal for its new engine, and it pays the best of any trade in town.', 'cotton', array['cotton']::text[], 835, 455, '[{"to":"wharf","kind":"canal"},{"to":"exchange","kind":"road"}]'::jsonb),
  ('wharf', 'The Canal Wharf', 'Canal Wharf', 'Trade and transport', 'Narrowboats, a hand crane and a tally clerk. Every good that enters or leaves Bramstead crosses these stones.', null, array['coal', 'iron', 'cotton', 'beer']::text[], 505, 345, '[{"to":"foundry","kind":"canal"},{"to":"mill","kind":"canal"},{"to":"tavern","kind":"road"}]'::jsonb),
  ('tavern', 'The Red Lion Tavern', 'Red Lion', 'Beer, rumour and deals', 'A brewhouse behind and a taproom in front. More of the town’s business is settled at its tables than at the Exchange.', 'beer', array['beer']::text[], 205, 465, '[{"to":"colliery","kind":"road"},{"to":"wharf","kind":"road"}]'::jsonb),
  ('exchange', 'Bramstead Exchange & Bank', 'Exchange', 'Market and credit', 'Prices are chalked up at the bell, and loans are entered in a ledger that is never lost. Debts grow by the day here.', null, array['coal', 'iron', 'cotton', 'beer']::text[], 835, 195, '[{"to":"foundry","kind":"road"},{"to":"mill","kind":"road"}]'::jsonb)
on conflict do nothing;

insert into public.agents
  (id, name, profession, bio, personality, traits, skills, location_id, status, pounds, debt, credit_limit, energy, inventory, relationships, thoughts, recent_actions, discharge_tick, bankruptcies, memories, intention)
values
  ('josiah-thackeray', 'Josiah Thackeray', 'Colliery master', 'Leases the north shafts from a landlord he has never met. Counts every candle that goes underground.', array['Tight-fisted', 'Early riser', 'Slow to forgive']::text[], '{"thrift":0.9,"boldness":0.35,"sociability":0.35,"temper":0.6}'::jsonb, '{"coal":1.35,"iron":0.7}'::jsonb, 'colliery', 'active', 46, 0, 70, 100, '{"coal":8,"iron":0,"cotton":0,"beer":3}'::jsonb, '{"nathaniel-birch":22,"silas-crowther":14,"edmund-fairleigh":-18}'::jsonb, '[{"tick":0,"text":"The pumps held through the night. That is one day’s profit not lost to water."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('nathaniel-birch', 'Nathaniel Birch', 'Collier', 'Went down the pit at nine years old. Sells what coal he raises on his own account and trusts no ledger he cannot read.', array['Dogged', 'Plain-spoken', 'Generous in drink']::text[], '{"thrift":0.3,"boldness":0.55,"sociability":0.75,"temper":0.55}'::jsonb, '{"coal":1.15}'::jsonb, 'colliery', 'active', 9, 0, 20, 100, '{"coal":3,"iron":0,"cotton":0,"beer":2}'::jsonb, '{"josiah-thackeray":8,"hannah-winterbourne":34,"reuben-hartshorne":28}'::jsonb, '[{"tick":0,"text":"Nine pounds to my name. I have started a month with less."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('silas-crowther', 'Silas Crowther', 'Ironmaster', 'Built the second forge on borrowed money and has been shouting over the noise of it ever since.', array['Ambitious', 'Hot-tempered', 'Proud of his castings']::text[], '{"thrift":0.4,"boldness":0.9,"sociability":0.5,"temper":0.9}'::jsonb, '{"iron":1.4}'::jsonb, 'foundry', 'active', 38, 34, 90, 100, '{"coal":6,"iron":5,"cotton":0,"beer":0}'::jsonb, '{"martha-pellbrook":-26,"josiah-thackeray":10,"reuben-hartshorne":30}'::jsonb, '[{"tick":0,"text":"A cold furnace earns nothing, and the bank does not sleep."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('reuben-hartshorne', 'Reuben Hartshorne', 'Engine-wright', 'A journeyman smith who keeps other people’s engines running and draws his own on the backs of bills.', array['Ingenious', 'Absent-minded', 'Honest to a fault']::text[], '{"thrift":0.5,"boldness":0.6,"sociability":0.45,"temper":0.15}'::jsonb, '{"iron":1.2,"cotton":0.8}'::jsonb, 'foundry', 'active', 17, 0, 35, 100, '{"coal":3,"iron":2,"cotton":0,"beer":0}'::jsonb, '{"silas-crowther":18,"nathaniel-birch":28,"abigail-stokes":24}'::jsonb, '[{"tick":0,"text":"If the valve were seated a quarter-inch lower she would burn a third less coal."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('martha-pellbrook', 'Martha Pellbrook', 'Mill owner', 'Inherited two storeys of the mill and built two more. Reads the Liverpool prices before she reads her letters.', array['Calculating', 'Well-informed', 'Impatient with fools']::text[], '{"thrift":0.7,"boldness":0.75,"sociability":0.4,"temper":0.5}'::jsonb, '{"cotton":1.4}'::jsonb, 'mill', 'active', 72, 20, 110, 100, '{"coal":3,"iron":3,"cotton":6,"beer":0}'::jsonb, '{"silas-crowther":-20,"eliza-marlowe":32,"abigail-stokes":-8}'::jsonb, '[{"tick":0,"text":"Crowther wants more for loom iron every week. He will find I have a long memory."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('abigail-stokes', 'Abigail Stokes', 'Weaver', 'The best hand on the frames, and she knows it. Rents her own corner of the mill floor by the week.', array['Skilled', 'Sharp-tongued', 'Loyal to friends']::text[], '{"thrift":0.6,"boldness":0.4,"sociability":0.65,"temper":0.65}'::jsonb, '{"cotton":1.2}'::jsonb, 'mill', 'active', 14, 0, 30, 100, '{"coal":1,"iron":1,"cotton":2,"beer":0}'::jsonb, '{"martha-pellbrook":-15,"hannah-winterbourne":26,"reuben-hartshorne":20}'::jsonb, '[{"tick":0,"text":"Mrs Pellbrook counts my bolts twice. She may count them a third time if she likes."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('tobias-grindley', 'Tobias Grindley', 'Boatman', 'Lives aboard the narrowboat Patience with a dog and a great many opinions about lock-keepers.', array['Restless', 'Cheerful', 'Never in a hurry']::text[], '{"thrift":0.35,"boldness":0.65,"sociability":0.85,"temper":0.2}'::jsonb, '{"coal":0.8}'::jsonb, 'wharf', 'active', 24, 0, 40, 100, '{"coal":4,"iron":0,"cotton":0,"beer":2}'::jsonb, '{"eliza-marlowe":25,"hannah-winterbourne":22,"nathaniel-birch":16}'::jsonb, '[{"tick":0,"text":"Buy where they dig it, sell where they burn it. The rest is weather."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('eliza-marlowe', 'Eliza Marlowe', 'Cotton factor', 'Came from Liverpool with one trunk and a list of buyers. Has never yet told anyone what she paid for a thing.', array['Persuasive', 'Secretive', 'Quick to see a chance']::text[], '{"thrift":0.55,"boldness":0.8,"sociability":0.7,"temper":0.3}'::jsonb, '{"cotton":0.8}'::jsonb, 'wharf', 'active', 54, 0, 80, 100, '{"coal":0,"iron":0,"cotton":5,"beer":0}'::jsonb, '{"martha-pellbrook":28,"edmund-fairleigh":20,"tobias-grindley":18}'::jsonb, '[{"tick":0,"text":"Everyone in this town knows what a thing costs. Very few know what it will cost on Friday."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('hannah-winterbourne', 'Hannah Winterbourne', 'Tavern keeper', 'Brews at four in the morning and hears everything by nine at night. Keeps the slate and forgets no name on it.', array['Warm', 'Shrewd', 'A keeper of secrets, mostly']::text[], '{"thrift":0.55,"boldness":0.45,"sociability":0.95,"temper":0.35}'::jsonb, '{"beer":1.35}'::jsonb, 'tavern', 'active', 31, 0, 55, 100, '{"coal":2,"iron":0,"cotton":2,"beer":9}'::jsonb, '{"nathaniel-birch":30,"abigail-stokes":26,"tobias-grindley":24,"edmund-fairleigh":-12}'::jsonb, '[{"tick":0,"text":"Folk will go without cloth before they go without beer. I only need the coal to brew it."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null),
  ('edmund-fairleigh', 'Edmund Fairleigh', 'Bill broker', 'Took a desk at the Exchange after a disappointment in London that he describes differently each time.', array['Polished', 'Speculative', 'Easily slighted']::text[], '{"thrift":0.45,"boldness":0.85,"sociability":0.6,"temper":0.5}'::jsonb, '{}'::jsonb, 'exchange', 'active', 88, 0, 120, 100, '{"coal":0,"iron":2,"cotton":0,"beer":0}'::jsonb, '{"eliza-marlowe":22,"josiah-thackeray":-14,"martha-pellbrook":15}'::jsonb, '[{"tick":0,"text":"Iron is low and nobody has noticed. I shall not be the one to mention it."}]'::jsonb, '[]'::jsonb, null, 0, '[]'::jsonb, null)
on conflict do nothing;

insert into public.market_prices
  (resource, price, previous_price, day_open_price, base_price, stock, target_stock, history, last_swing_day)
values
  ('coal', 1.1, 1.1, 1.1, 1, 44, 50, '[1.1]'::jsonb, 0),
  ('iron', 3.1, 3.1, 3.1, 3, 27, 28, '[3.1]'::jsonb, 0),
  ('cotton', 5.2, 5.2, 5.2, 4.5, 22, 26, '[5.2]'::jsonb, 0),
  ('beer', 1.15, 1.15, 1.15, 1.1, 41, 44, '[1.15]'::jsonb, 0)
on conflict do nothing;

insert into public.events
  (id, tick, seq, day, type, location_id, agent_id, target_id, summary, data)
values
  ('0-0', 0, 0, 1, 'town', 'exchange', null, null, 'The bell was rung at the Exchange and the books of Bramstead were opened.', '{}'::jsonb),
  ('0-1', 0, 1, 1, 'loan', 'exchange', 'silas-crowther', null, 'Silas Crowther’s note for £34 was carried over into the new ledger.', '{}'::jsonb),
  ('0-2', 0, 2, 1, 'loan', 'exchange', 'martha-pellbrook', null, 'Martha Pellbrook’s note for £20 was carried over into the new ledger.', '{}'::jsonb),
  ('0-3', 0, 3, 1, 'talk', 'tavern', 'hannah-winterbourne', null, 'Hannah Winterbourne said to the taproom: “Pay what you owe or bring me coal. I will take either.”', '{}'::jsonb),
  ('0-4', 0, 4, 1, 'town', 'wharf', null, null, 'The first boats of the season came down through the ice to the Canal Wharf.', '{}'::jsonb)
on conflict do nothing;

insert into public.conversations
  (id, tick, seq, day, location_id, speaker_id, listener_id, about_id, tone, message)
values
  ('0-c0', 0, 0, 1, 'wharf', 'tobias-grindley', 'eliza-marlowe', null, 'friendly', 'Ice is off the top lock. You will have your cloth moving by noon if the horse agrees.')
on conflict do nothing;

insert into public.gazette_editions
  (day, tick, date_label, headline, lead, articles, prices, notices)
values
  (0, 0, 'Sunday, 28th February 1790', 'Bramstead opens its books', 'Tomorrow the Exchange begins its first full season with ten principal tradesmen on its rolls, a treasury of £600 and no certainty about any of it. Coal, iron, cotton and beer will be priced openly at the bell, and what is scarce will be dear.', '[{"heading":"Two notes carried over","body":"Mr Silas Crowther of the Ironworks enters the season owing £34, and Mrs Martha Pellbrook of the Mill £20. The bank charges two parts in a hundred by the day and will wait on neither."},{"heading":"The canal is clear","body":"Boats may pass from the Colliery to the Mill without hindrance. The toll at each cut is two shillings, and those without it may walk."}]'::jsonb, '[{"resource":"coal","open":1.1,"close":1.1},{"resource":"iron","open":3.1,"close":3.1},{"resource":"cotton","open":5.2,"close":5.2},{"resource":"beer","open":1.15,"close":1.15}]'::jsonb, array['The Red Lion reminds its patrons that the slate is not a gift.', 'Any person unable to meet a debt will have goods seized to its value.']::text[])
on conflict do nothing;

insert into public.world_state
  (id, seed, tick, day, phase, date_label, treasury, bonds, matters, mind)
values
  (1, 1790, 0, 1, 'Morning', 'Monday, 1st March 1790', 600, '[]'::jsonb, '[]'::jsonb, 'mock')
on conflict do nothing;

commit;
