-- Powered by TfL Open Data. Contains OS data © Crown copyright and database right 2026.
-- Source: TfL Unified API StopPoint records, retrieved 2026-11-27.
-- https://api.tfl.gov.uk/StopPoint/{id}
-- Public-sector information under Open Government Licence v3.0, with TfL attribution terms.
-- https://tfl.gov.uk/corporate/data-sources
-- https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service
-- National Rail stop coordinates use National Public Transport Access Nodes (NaPTAN), via TfL.
-- Source publisher: Department for Transport; reuse under the UK Open Government Licence.
-- https://www.data.gov.uk/dataset/ff93ffc1-6656-47d8-9155-85ea0b8f2251/naptan
-- Bromley South and Streatham coordinates cross-checked against the DfT rail extract (ATCO area 910).
-- https://naptan.api.dft.gov.uk/v1/access-nodes?dataFormat=csv&atcoAreaCodes=910
-- Station rows only. Facility assignments are set in the app.

begin;

insert into public.london_stations (id, name, lat, lon, lines) values
  ('940GZZLUALD', 'Aldgate', 51.514246, -0.075689, 'Circle, Metropolitan'),
  ('HUBBAN', 'Bank', 51.513395, -0.089095, 'Central, DLR, Northern, Waterloo & City'),
  ('940GZZLUBBN', 'Barbican', 51.520275, -0.097993, 'Circle, Hammersmith & City, Metropolitan'),
  ('910GBTHNLGR', 'Bethnal Green (Overground)', 51.523917, -0.059568, 'Greater Anglia, Weaver'),
  ('940GZZLUBLG', 'Bethnal Green (Underground)', 51.527222, -0.055506, 'Central'),
  ('HUBBRX', 'Brixton', 51.462961, -0.114531, 'Southeastern, Victoria'),
  ('910GBROMLYS', 'Bromley South', 51.399976, 0.017344, 'Southeastern, Thameslink'),
  ('910GCAMHTH', 'Cambridge Heath', 51.531973, -0.057279, 'Greater Anglia, Weaver'),
  ('HUBCAN', 'Canning Town', 51.514029, 0.008025, 'DLR, Jubilee'),
  ('HUBCHX', 'Charing Cross', 51.507819, -0.126137, 'Bakerloo, Northern, Southeastern'),
  ('HUBCLJ', 'Clapham Junction', 51.463724, -0.168997, 'Mildmay, Southern, South Western Railway, Windrush'),
  ('940GZZLUEMB', 'Embankment', 51.507058, -0.122666, 'Bakerloo, Circle, District, Northern'),
  ('910GENFLDTN', 'Enfield Town', 51.652026, -0.079328, 'Weaver'),
  ('HUBEUS', 'Euston', 51.527365, -0.132754, 'Avanti West Coast, Lioness, Northern, Victoria, West Midlands Trains'),
  ('HUBFPK', 'Finsbury Park', 51.564778, -0.105876, 'Great Northern, Piccadilly, Thameslink, Victoria'),
  ('940GZZLUGPS', 'Great Portland Street', 51.52384, -0.144262, 'Circle, Hammersmith & City, Metropolitan'),
  ('940GZZLUGPK', 'Green Park', 51.506947, -0.142787, 'Jubilee, Piccadilly, Victoria'),
  ('HUBGNW', 'Greenwich', 51.478235, -0.014096, 'DLR, Southeastern, Thameslink'),
  ('HUBHMS', 'Hammersmith', 51.492304, -0.223619, 'Circle, District, Hammersmith & City, Piccadilly'),
  ('940GZZLUHBN', 'Holborn', 51.51758, -0.120475, 'Central, Piccadilly'),
  ('910GHOXTON', 'Hoxton', 51.531512, -0.075681, 'Windrush'),
  ('HUBKGX', 'King''s Cross St Pancras', 51.531683, -0.123538, 'Circle, East Midlands Railway, Grand Central, Great Northern, Hammersmith & City, Hull Trains, London North Eastern Railway, Lumo, Metropolitan, Northern, Piccadilly, Southeastern, Thameslink, Victoria'),
  ('940GZZLULSQ', 'Leicester Square', 51.511386, -0.128426, 'Northern, Piccadilly'),
  ('HUBLEW', 'Lewisham', 51.465081, -0.013016, 'DLR, Southeastern, Thameslink'),
  ('HUBLST', 'Liverpool Street', 51.51794, -0.083162, 'c2c, Central, Circle, Elizabeth line, Greater Anglia, Hammersmith & City, Metropolitan, Weaver'),
  ('HUBLBG', 'London Bridge', 51.505881, -0.086807, 'Jubilee, Northern, Southeastern, Southern, Thameslink'),
  ('910GLONFLDS', 'London Fields', 51.541153, -0.057753, 'Greater Anglia, Weaver'),
  ('940GZZLUMMT', 'Monument', 51.5107, -0.085969, 'Circle, District'),
  ('HUBZMG', 'Moorgate', 51.518338, -0.088627, 'Circle, Great Northern, Hammersmith & City, Metropolitan, Northern'),
  ('HUBOLD', 'Old Street', 51.526065, -0.088193, 'Great Northern, Northern'),
  ('940GZZLUOXC', 'Oxford Circus', 51.515224, -0.141903, 'Bakerloo, Central, Victoria'),
  ('HUBPAD', 'Paddington', 51.516981, -0.17616, 'Bakerloo, Circle, District, Elizabeth line, Great Western Railway, Hammersmith & City, Heathrow Express'),
  ('910GPCKHMRY', 'Peckham Rye', 51.470034, -0.069414, 'Southeastern, Southern, Thameslink, Windrush'),
  ('940GZZLUPCC', 'Piccadilly Circus', 51.51005, -0.133798, 'Bakerloo, Piccadilly'),
  ('HUBSVS', 'Seven Sisters', 51.582931, -0.073306, 'Greater Anglia, Victoria, Weaver'),
  ('910GSHRDHST', 'Shoreditch High Street', 51.523375, -0.075246, 'Windrush'),
  ('940GZZLUSWN', 'South Wimbledon', 51.415309, -0.192005, 'Northern'),
  ('HUBSRA', 'Stratford', 51.541508, -0.00241, 'c2c, Central, DLR, Elizabeth line, Greater Anglia, Jubilee, Mildmay'),
  ('910GSTRETHM', 'Streatham', 51.425808, -0.13155, 'Southern, Thameslink'),
  ('HUBTCR', 'Tottenham Court Road', 51.516018, -0.130888, 'Central, Elizabeth line, Northern'),
  ('HUBVIC', 'Victoria', 51.495812, -0.143826, 'Circle, District, Gatwick Express, Southeastern, Southern, Thameslink, Victoria'),
  ('HUBWAT', 'Waterloo', 51.504269, -0.113356, 'Bakerloo, Jubilee, Northern, South Western Railway, Waterloo & City'),
  ('HUBZWL', 'Whitechapel', 51.519498, -0.059858, 'District, Elizabeth line, Hammersmith & City, Windrush'),
  ('910GWHHRTLA', 'White Hart Lane', 51.605037, -0.070914, 'Weaver'),
  ('940GZZLUWOG', 'Wood Green', 51.597479, -0.109886, 'Piccadilly')
on conflict (id) do nothing;

commit;
