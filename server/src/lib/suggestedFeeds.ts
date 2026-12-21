// Feeds offered to someone who hasn't got any yet — on the first-run screen and
// from the feed manager's Discover tab.
//
// The bar for being on this list: a stable, well-formed feed from a publisher
// that has been around long enough to still be there next year. Nothing here is
// subscribed without the user picking it.
//
// ── Paywalled publishers are included, and labelled ──
// Excluding them would leave out a good deal of the best writing on the web,
// and their feeds are genuinely useful even unpaid: the headline and summary
// are real, and they are how you decide whether a piece is worth your one free
// article. What is not acceptable is finding out at the wall. Anything behind
// one carries `access` (see FeedAccess), which the picker prints on the card.
//
// **Every entry was fetched and confirmed to return items before being added**
// (last swept 2026-08-07; Architecture, Interiors and the Culture/Design
// additions 2026-08-16; everything below swept 2026-12-16: Books, Film & TV,
// Music, Food, Travel, Axios, Fast Company, Game Developer, The Drive,
// Codrops, Nautilus, Astral Codex Ten, then - same day, second pass - the AI
// shelf (Import AI, Interconnects, The Gradient, Microsoft Research) and
// Kotaku, TNW, Krebs on Security, Schneier, Vox, The Hill, Mother Jones,
// Marginal Revolution, Noahpinion and Make; Cascadia Daily News 2026-12-17).
// Feeds that didn't survive that check and should not be re-added without
// re-testing:
//   - Autoblog — a DataDome bot wall: /rss.xml answers 403 with a JavaScript
//     challenge to our fetcher's user agent (checked 2026-12-17 from the dev
//     machine with both curl and Node's fetch). The FeedBurner address that
//     does answer is autoblog.it, the Italian sister site, not this one. The
//     operator's instance sits on a different IP and may fare better — re-test
//     from the server before re-adding; the Cars shelf (The Autopian, Car and
//     Driver, Motor1) covers the gap until then.
//   - Nature — blocks our fetcher outright
//   - AP News — /index.rss answers 401 "Invalid client credentials"; their
//     public RSS is gone
//   - New Scientist — 406 to a non-browser user agent
//   - Sports Illustrated, NIH news releases — 404, feeds retired
//   - Washington Post — resolves, but returns 4 items, too thin to be useful
//   - Metropolis — 200, but nothing parseable comes back
//   - Dwell, Wallpaper*/feed, itsnicethat.com/rss, AIGA Eye on Design,
//     World-Architects, Frame, The Art Newspaper, The Spruce — 404
//   - Places Journal — 403 to our user agent
//   - Brand New — parses, but the newest item is from 2020
//   - Typewolf — returns items, none of which carry a date, so they sort to
//     the bottom of the river and stay there
//   - BLDGBLOG, Failed Architecture, Juxtapoz — real, but months between posts
//   - MoCo Loco — times out
//   - From the 2026-12-16 sweeps, same rules: Paris Review and Serious Eats —
//     403 to our user agent; Bon Appétit, The Kitchn, Cook's Illustrated,
//     Vulture, Inc, HBR, AFAR, Thrillist, Lonely Planet, SmarterTravel, LRB,
//     Bookforum, GamesIndustry.biz, Nintendo Life, Politico, Semafor — 404,
//     feeds retired or never public; Pitchfork /rss/, Bandcamp Daily, EDGE and
//     Popular Photography — 200 but an HTML page or nothing parseable; Paul
//     Graham's rss.xml — a hand-rolled list with no <item>s; Reverse Shot —
//     200, zero items; Food52 — 429 rate-limited to everyone; IGN and Sky &
//     Telescope — 403; Beats Per Minute, Every Damn Day, Instructables' blog
//     and eaters' old the.eater.com host — connection fails; Wait But Why and
//     Overreacted — real feeds, but months between posts, the same line
//     BLDGBLOG was held over.
//
// Two addresses here are FeedBurner (ArchDaily's own /rss/ is used instead;
// It's Nice That has no working direct feed). FeedBurner is the weakest link on
// this list — if either goes quiet, check for a direct address first.
//
// ── One list ──
// Everything here is offered in both places it can be: the first-run picker and
// the manager's Discover tab. The picker used to draw a short "starter" subset,
// on the theory that a screenful was friendlier than a directory; in practice it
// hid most of the list from the one audience that hasn't seen any of it, and the
// categories on that screen read as though they held two feeds each. It scrolls
// instead, grouped by category, and nothing is subscribed until it's picked.

/**
 * How much of a publisher's writing the feed actually gets you.
 *
 * A paywalled feed is still worth following - the headlines and summaries are
 * real, and they are how you decide whether a piece is worth your one free
 * article - but finding that out by clicking through to a wall is a poor way to
 * learn it. Absent means everything in the feed is free to read.
 */
export type FeedAccess = 'metered' | 'subscriber';

export interface SuggestedFeed {
  name: string;
  url: string;
  site: string;
  blurb: string;
  category: string;
  /** Set when the articles are behind a paywall, whole or partial. */
  access?: FeedAccess;
}

export interface SuggestedCategory {
  name: string;
  color: string;
}

export const SUGGESTED_CATEGORIES: SuggestedCategory[] = [
  { name: 'Tech',        color: '#5E6AD2' },
  // Deep violet, darker than either purple neighbour: this shelf earns its own
  // name because the app takes the subject seriously enough to build with it.
  { name: 'AI',          color: '#7209B7' },
  { name: 'News',        color: '#EA4C89' },
  { name: 'Science',     color: '#0FB57B' },
  { name: 'Culture',     color: '#F48024' },
  // The reading-and-watching shelves, next to Culture because that is the
  // shelf they were split out of: books, screens and music each earned enough
  // entries to be worth a name of their own. Tan for paper, red for the marquee,
  // deep violet for the stage.
  { name: 'Books',       color: '#D4A373' },
  { name: 'Film & TV',   color: '#E63946' },
  { name: 'Music',       color: '#6A4C93' },
  { name: 'Programming', color: '#7C5CFC' },
  { name: 'Design',      color: '#E0479E' },
  // Next to Design rather than anywhere else, because that is the shelf a
  // reader looks on for them. Slate for the drawing, terracotta for the room.
  { name: 'Architecture', color: '#6E8CA0' },
  { name: 'Interiors',    color: '#C2703D' },
  // Places, and then what to do when you get there - turquoise for the map,
  // gold for the table.
  { name: 'Travel',       color: '#00CED1' },
  { name: 'Food',         color: '#FFB703' },
  { name: 'Business',    color: '#00A8E8' },
  { name: 'Gaming',      color: '#A259FF' },
  { name: 'Sports',      color: '#1DB954' },
  { name: 'Health',      color: '#24A0ED' },
  { name: 'Cars',        color: '#FF6600' },
];

export const SUGGESTED_FEEDS: SuggestedFeed[] = [
  // ── Tech ──
  {
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    site: 'theverge.com',
    blurb: 'Consumer tech, gadgets and the culture around them.',
    category: 'Tech',
  },
  {
    name: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    site: 'arstechnica.com',
    blurb: 'Deep, technical reporting on computing and policy.',
    category: 'Tech',
  },
  {
    name: 'Hacker News',
    url: 'https://hnrss.org/frontpage',
    site: 'news.ycombinator.com',
    blurb: 'The front page — programming, startups, and arguments.',
    category: 'Tech',
  },
  {
    name: 'TechCrunch',
    url: 'https://techcrunch.com/feed/',
    site: 'techcrunch.com',
    blurb: 'Startups, funding rounds and the industry that follows them.',
    category: 'Tech',
  },
  {
    name: 'Engadget',
    url: 'https://www.engadget.com/rss.xml',
    site: 'engadget.com',
    blurb: 'Hardware reviews and consumer electronics news.',
    category: 'Tech',
  },
  {
    name: '404 Media',
    url: 'https://www.404media.co/rss/',
    site: '404media.co',
    blurb: 'Journalist-owned reporting on the seedier corners of tech.',
    category: 'Tech',
  },
  {
    name: 'WIRED',
    url: 'https://www.wired.com/feed/rss',
    site: 'wired.com',
    blurb: 'Technology, science and the culture they keep reshaping.',
    category: 'Tech',
    access: 'metered',
  },
  {
    name: 'MIT Technology Review',
    url: 'https://www.technologyreview.com/feed/',
    site: 'technologyreview.com',
    blurb: 'What the research actually says, minus the press release.',
    category: 'Tech',
    access: 'metered',
  },
  {
    name: 'Stratechery',
    url: 'https://stratechery.com/feed/',
    site: 'stratechery.com',
    blurb: 'Ben Thompson on the strategy behind the tech industry.',
    category: 'Tech',
    access: 'subscriber',
  },
  {
    name: 'Rest of World',
    url: 'https://restofworld.org/feed/latest',
    site: 'restofworld.org',
    blurb: 'Technology reporting from outside the Western bubble.',
    category: 'Tech',
  },
  {
    name: 'Daring Fireball',
    url: 'https://daringfireball.net/feeds/main',
    site: 'daringfireball.net',
    blurb: 'John Gruber on Apple, and on writing about Apple.',
    category: 'Tech',
  },
  {
    name: 'The Next Web',
    url: 'https://thenextweb.com/feed/',
    site: 'thenextweb.com',
    blurb: 'European tech - startups, funding and the web itself.',
    category: 'Tech',
  },
  {
    name: 'Krebs on Security',
    url: 'https://krebsonsecurity.com/feed/',
    site: 'krebsonsecurity.com',
    blurb: 'Breach-by-breach investigative reporting on cybercrime.',
    category: 'Tech',
  },
  {
    name: 'Schneier on Security',
    url: 'https://www.schneier.com/feed/',
    site: 'schneier.com',
    blurb: 'Bruce Schneier on security, privacy and the trade-offs between them.',
    category: 'Tech',
  },

  // ── AI ──
  // The people building and arguing about frontier models, written by the
  // people doing it - which is the only reason this shelf exists rather than
  // these four living scattered through Tech and Programming.
  {
    name: 'Import AI',
    url: 'https://importai.substack.com/feed',
    site: 'importai.substack.com',
    blurb: 'Jack Clark’s weekly briefing on frontier AI - papers, policy and compute.',
    category: 'AI',
  },
  {
    name: 'Interconnects',
    url: 'https://www.interconnects.ai/feed',
    site: 'interconnects.ai',
    blurb: 'Nathan Lambert on language models, from inside the labs.',
    category: 'AI',
  },
  {
    name: 'The Gradient',
    url: 'https://thegradient.pub/feed/',
    site: 'thegradient.pub',
    blurb: 'Long-form AI research writing, past the announcement cycle.',
    category: 'AI',
  },
  {
    name: 'Microsoft Research',
    url: 'https://www.microsoft.com/en-us/research/blog/feed/',
    site: 'microsoft.com',
    blurb: 'The research behind the products - AI, systems and science, in their own words.',
    category: 'AI',
  },

  // ── News ──
  {
    name: 'NPR News',
    url: 'https://feeds.npr.org/1001/rss.xml',
    site: 'npr.org',
    blurb: 'US and world headlines, updated through the day.',
    category: 'News',
  },
  {
    name: 'BBC News',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    site: 'bbc.co.uk',
    blurb: 'World news from the BBC.',
    category: 'News',
  },
  {
    name: 'The Guardian',
    url: 'https://www.theguardian.com/world/rss',
    site: 'theguardian.com',
    blurb: 'World news and long-form reporting.',
    category: 'News',
  },
  {
    name: 'Al Jazeera',
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    site: 'aljazeera.com',
    blurb: 'World news with a different centre of gravity.',
    category: 'News',
  },
  {
    name: 'PBS NewsHour',
    url: 'https://www.pbs.org/newshour/feeds/rss/headlines',
    site: 'pbs.org',
    blurb: 'US headlines at a slower, longer pace.',
    category: 'News',
  },
  {
    name: 'CBC News',
    url: 'https://www.cbc.ca/webfeed/rss/rss-topstories',
    site: 'cbc.ca',
    blurb: "Canada's public broadcaster, top stories.",
    category: 'News',
  },
  {
    name: 'France 24',
    url: 'https://www.france24.com/en/rss',
    site: 'france24.com',
    blurb: 'French public international news, in English.',
    category: 'News',
  },
  {
    name: 'Deutsche Welle',
    url: 'https://rss.dw.com/rdf/rss-en-all',
    site: 'dw.com',
    blurb: 'German public international news, in English.',
    category: 'News',
  },
  {
    name: 'The Economist',
    url: 'https://www.economist.com/latest/rss.xml',
    site: 'economist.com',
    blurb: 'World affairs and economics, weekly and opinionated.',
    category: 'News',
    access: 'subscriber',
  },
  {
    name: 'The New York Times',
    url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml',
    site: 'nytimes.com',
    blurb: 'The front page, refreshed through the day.',
    category: 'News',
    access: 'metered',
  },
  {
    name: 'Vox',
    url: 'https://www.vox.com/rss/index.xml',
    site: 'vox.com',
    blurb: 'Explanatory news and culture - the context kept in.',
    category: 'News',
  },
  {
    name: 'The Hill',
    url: 'https://thehill.com/feed/',
    site: 'thehill.com',
    blurb: 'Congress, campaigns and the daily pulse of Washington.',
    category: 'News',
  },
  {
    name: 'Mother Jones',
    url: 'https://www.motherjones.com/feed/',
    site: 'motherjones.com',
    blurb: 'Accountable journalism - politics, media and power.',
    category: 'News',
  },
  {
    name: 'Cascadia Daily News',
    url: 'https://cascadiadaily.com/feed/',
    site: 'cascadiadaily.com',
    blurb: 'Local reporting from Whatcom County and the sound north of it.',
    category: 'News',
  },

  // ── Science ──
  {
    name: 'Quanta Magazine',
    url: 'https://api.quantamagazine.org/feed/',
    site: 'quantamagazine.org',
    blurb: 'Mathematics and fundamental science, beautifully explained.',
    category: 'Science',
  },
  {
    name: 'NASA',
    url: 'https://www.nasa.gov/news-release/feed/',
    site: 'nasa.gov',
    blurb: 'Missions, discoveries and the occasional stunning photo.',
    category: 'Science',
  },
  {
    name: 'Science Daily',
    url: 'https://www.sciencedaily.com/rss/all.xml',
    site: 'sciencedaily.com',
    blurb: 'Research findings across every field, as they are published.',
    category: 'Science',
  },
  {
    name: 'Phys.org',
    url: 'https://phys.org/rss-feed/',
    site: 'phys.org',
    blurb: 'Physics, space and technology research, in volume.',
    category: 'Science',
  },
  {
    name: 'Scientific American',
    url: 'https://www.scientificamerican.com/platform/syndication/rss/',
    site: 'scientificamerican.com',
    blurb: 'Science journalism with a very long memory.',
    category: 'Science',
  },
  {
    name: 'Space.com',
    url: 'https://www.space.com/feeds/all',
    site: 'space.com',
    blurb: 'Launches, astronomy and the business of getting up there.',
    category: 'Science',
  },
  {
    name: 'ESA Top News',
    url: 'https://www.esa.int/rssfeed/Our_Activities/Space_News',
    site: 'esa.int',
    blurb: 'The European Space Agency, in its own words.',
    category: 'Science',
  },
  {
    name: 'NASA Image of the Day',
    url: 'https://www.nasa.gov/rss/dyn/lg_image_of_the_day.rss',
    site: 'nasa.gov',
    blurb: 'One photograph a day, and it earns the slot.',
    category: 'Science',
  },
  {
    name: 'Nautilus',
    url: 'https://nautil.us/feed/',
    site: 'nautil.us',
    blurb: 'Essays on science, medicine and mind - longer than a headline allows.',
    category: 'Science',
  },

  // ── Culture ──
  {
    name: 'Aeon',
    url: 'https://aeon.co/feed.rss',
    site: 'aeon.co',
    blurb: 'Essays on philosophy, science and being a person.',
    category: 'Culture',
  },
  {
    name: 'Kottke',
    url: 'https://feeds.kottke.org/main',
    site: 'kottke.org',
    blurb: 'A long-running blog of interesting things.',
    category: 'Culture',
  },
  {
    name: 'The Atlantic',
    url: 'https://www.theatlantic.com/feed/all/',
    site: 'theatlantic.com',
    blurb: 'Politics, culture and ideas at length.',
    category: 'Culture',
    access: 'metered',
  },
  {
    name: 'The New Yorker',
    url: 'https://www.newyorker.com/feed/everything',
    site: 'newyorker.com',
    blurb: 'Reporting, criticism and fiction. Everything they publish.',
    category: 'Culture',
    access: 'metered',
  },
  {
    name: 'Longreads',
    url: 'https://longreads.com/feed/',
    site: 'longreads.com',
    blurb: 'The best long-form writing on the web, gathered up.',
    category: 'Culture',
  },
  {
    name: 'The Marginalian',
    url: 'https://www.themarginalian.org/feed/',
    site: 'themarginalian.org',
    blurb: 'Maria Popova on books, art and how to live.',
    category: 'Culture',
  },
  {
    name: 'The Public Domain Review',
    url: 'https://publicdomainreview.org/rss.xml',
    site: 'publicdomainreview.org',
    blurb: 'Curiosities from the archives, out of copyright.',
    category: 'Culture',
  },
  // Art lives here rather than under Interiors, which is about rooms and the
  // things in them. Culture already held the archive and the essay end of this.
  {
    name: 'Hyperallergic',
    url: 'https://hyperallergic.com/feed/',
    site: 'hyperallergic.com',
    blurb: 'Art criticism with a political spine.',
    category: 'Culture',
  },
  {
    name: 'ARTnews',
    url: 'https://www.artnews.com/feed/',
    site: 'artnews.com',
    blurb: "The art world's news desk - museums, sales and the disputes between them.",
    category: 'Culture',
  },
  {
    name: 'Contemporary Art Daily',
    url: 'https://www.contemporaryartdaily.com/feed/',
    site: 'contemporaryartdaily.com',
    blurb: 'Exhibitions documented in photographs and almost no words.',
    category: 'Culture',
  },
  {
    name: 'Artnet News',
    url: 'https://news.artnet.com/feed',
    site: 'news.artnet.com',
    blurb: 'The art market, and who is buying.',
    category: 'Culture',
  },
  {
    name: 'Open Culture',
    url: 'https://www.openculture.com/feed',
    site: 'openculture.com',
    blurb: 'Free films, courses and cultural ephemera, gathered daily.',
    category: 'Culture',
  },
  {
    name: 'Astral Codex Ten',
    url: 'https://astralcodexten.substack.com/feed',
    site: 'astralcodexten.substack.com',
    blurb: 'Scott Alexander on science, rationality and the questions nobody staffs.',
    category: 'Culture',
  },

  // ── Books ──
  {
    name: 'Lit Hub',
    url: 'https://lithub.com/feed/',
    site: 'lithub.com',
    blurb: 'Book news, excerpts and criticism - the daily life of reading.',
    category: 'Books',
  },
  {
    name: 'Electric Literature',
    url: 'https://electricliterature.com/feed',
    site: 'electricliterature.com',
    blurb: 'Fiction, poetry and essays, including stories you won’t find elsewhere.',
    category: 'Books',
  },
  {
    name: 'Guernica',
    url: 'https://www.guernicamag.com/feed/',
    site: 'guernicamag.com',
    blurb: 'Arts and politics in long form - reportage, fiction and criticism.',
    category: 'Books',
  },

  // ── Film & TV ──
  {
    name: 'IndieWire',
    url: 'https://www.indiewire.com/feed/rss2',
    site: 'indiewire.com',
    blurb: 'Film and TV industry news - festivals, streamers and what gets made.',
    category: 'Film & TV',
  },
  {
    name: 'The A.V. Club',
    url: 'https://avclub.com/rss',
    site: 'avclub.com',
    blurb: 'TV and film criticism since 1993, with a sense of humor about it.',
    category: 'Film & TV',
  },
  {
    name: 'Collider',
    url: 'https://collider.com/feed/',
    site: 'collider.com',
    blurb: 'Interviews, reviews and entertainment coverage, published constantly.',
    category: 'Film & TV',
  },

  // ── Music ──
  {
    name: 'Stereogum',
    url: 'https://stereogum.com/feed/',
    site: 'stereogum.com',
    blurb: 'Indie rock news and album streams, posted all day long.',
    category: 'Music',
  },
  {
    name: 'PopMatters',
    url: 'https://www.popmatters.com/rss',
    site: 'popmatters.com',
    blurb: 'Music criticism with the patience for a whole essay.',
    category: 'Music',
  },
  {
    name: 'The Quietus',
    url: 'https://thequietus.com/feed',
    site: 'thequietus.com',
    blurb: 'Music writing past the headlines - reviews, features and deep cuts.',
    category: 'Music',
  },
  {
    name: 'Aquarium Drunkard',
    url: 'https://www.aquariumdrunkard.com/feed',
    site: 'aquariumdrunkard.com',
    blurb: 'An eclectic music journal - psych, country and everything between.',
    category: 'Music',
  },

  // ── Programming ──
  {
    name: 'Lobsters',
    url: 'https://lobste.rs/rss',
    site: 'lobste.rs',
    blurb: 'Computing link aggregator. Quieter and more technical than HN.',
    category: 'Programming',
  },
  {
    name: 'Simon Willison',
    url: 'https://simonwillison.net/atom/everything/',
    site: 'simonwillison.net',
    blurb: 'Working notes on LLMs, Python and building things.',
    category: 'Programming',
  },
  {
    name: 'Julia Evans',
    url: 'https://jvns.ca/atom.xml',
    site: 'jvns.ca',
    blurb: 'Systems, debugging and networking, explained kindly.',
    category: 'Programming',
  },
  {
    name: 'The GitHub Blog',
    url: 'https://github.blog/feed/',
    site: 'github.blog',
    blurb: 'Platform changes, engineering posts and security advisories.',
    category: 'Programming',
  },
  {
    name: 'CSS-Tricks',
    url: 'https://css-tricks.com/feed/',
    site: 'css-tricks.com',
    blurb: 'Front-end techniques, with the code to go with them.',
    category: 'Programming',
  },

  // ── Design ──
  {
    name: 'Smashing Magazine',
    url: 'https://www.smashingmagazine.com/feed/',
    site: 'smashingmagazine.com',
    blurb: 'Long, practical articles on design and front-end craft.',
    category: 'Design',
  },
  {
    name: 'A List Apart',
    url: 'https://alistapart.com/main/feed/',
    site: 'alistapart.com',
    blurb: 'Web standards and design thinking, since forever.',
    category: 'Design',
  },
  {
    name: 'Core77',
    url: 'https://www.core77.com/blog/rss.xml',
    site: 'core77.com',
    blurb: 'Industrial design — objects, tools and how they got made.',
    category: 'Design',
  },
  {
    name: 'Colossal',
    url: 'https://www.thisiscolossal.com/feed/',
    site: 'thisiscolossal.com',
    blurb: 'Art and visual culture. Worth it for the pictures alone.',
    category: 'Design',
  },
  {
    name: "It's Nice That",
    url: 'https://feeds.feedburner.com/itsnicethat/SlXC',
    site: 'itsnicethat.com',
    blurb: 'Graphic design and illustration, and the people making it.',
    category: 'Design',
  },
  {
    name: 'PRINT Magazine',
    url: 'https://www.printmag.com/feed/',
    site: 'printmag.com',
    blurb: 'Graphic design history, criticism and practice.',
    category: 'Design',
  },
  {
    name: 'Design Observer',
    url: 'https://designobserver.com/feed/',
    site: 'designobserver.com',
    blurb: 'Essays on design and the consequences of it.',
    category: 'Design',
  },
  {
    name: 'Nielsen Norman Group',
    url: 'https://www.nngroup.com/feed/rss/',
    site: 'nngroup.com',
    blurb: 'Usability research, with the evidence attached.',
    category: 'Design',
  },
  {
    name: 'UX Collective',
    url: 'https://uxdesign.cc/feed',
    site: 'uxdesign.cc',
    blurb: 'Practitioner writing on product and interface design.',
    category: 'Design',
  },
  {
    name: 'Sidebar',
    url: 'https://sidebar.io/feed.xml',
    site: 'sidebar.io',
    blurb: 'Five design links a day, chosen by hand.',
    category: 'Design',
  },
  {
    name: 'swissmiss',
    url: 'https://www.swiss-miss.com/feed',
    site: 'swiss-miss.com',
    blurb: 'A design blog that has been going since 2005, and still is.',
    category: 'Design',
  },
  {
    name: 'Codrops',
    url: 'https://tympanus.net/codrops/feed/',
    site: 'tympanus.net',
    blurb: 'Front-end inspiration, and the tutorials behind it.',
    category: 'Design',
  },
  {
    name: 'Make',
    url: 'https://makezine.com/feed/',
    site: 'makezine.com',
    blurb: 'Projects, teardowns and hacks from the maker world.',
    category: 'Design',
  },

  // ── Architecture ──
  {
    name: 'Dezeen',
    url: 'https://www.dezeen.com/feed/',
    site: 'dezeen.com',
    blurb: 'Architecture and design, published relentlessly and photographed well.',
    category: 'Architecture',
  },
  {
    name: 'ArchDaily',
    url: 'https://www.archdaily.com/rss/',
    site: 'archdaily.com',
    blurb: 'Buildings in detail - plans, sections and the photographs to go with them.',
    category: 'Architecture',
  },
  {
    name: 'designboom',
    url: 'https://www.designboom.com/feed/',
    site: 'designboom.com',
    blurb: 'Architecture, art and industrial design, mostly told in pictures.',
    category: 'Architecture',
  },
  {
    name: "The Architect's Newspaper",
    url: 'https://www.archpaper.com/feed/',
    site: 'archpaper.com',
    blurb: 'The profession itself - practices, commissions and US building policy.',
    category: 'Architecture',
  },
  {
    name: 'Architizer',
    url: 'https://architizer.com/blog/feed/',
    site: 'architizer.com',
    blurb: 'Projects, building products and the awards circuit.',
    category: 'Architecture',
  },
  {
    name: 'Common Edge',
    url: 'https://commonedge.org/feed/',
    site: 'commonedge.org',
    blurb: 'Argument about architecture and the public it gets built for.',
    category: 'Architecture',
  },
  {
    name: '99% Invisible',
    url: 'https://feeds.99percentinvisible.org/99percentinvisible',
    site: '99percentinvisible.org',
    blurb: 'The design of the built world, one overlooked thing at a time.',
    category: 'Architecture',
  },
  {
    name: 'Curbed',
    url: 'https://www.curbed.com/rss/index.xml',
    site: 'curbed.com',
    blurb: 'Cities, housing and what it now costs to live in them.',
    category: 'Architecture',
    access: 'metered',
  },
  {
    name: 'The Architectural Review',
    url: 'https://www.architectural-review.com/feed',
    site: 'architectural-review.com',
    blurb: 'Criticism and history, from a magazine at it since 1896.',
    category: 'Architecture',
    access: 'subscriber',
  },

  // ── Interiors ──
  {
    name: 'Design Milk',
    url: 'https://design-milk.com/feed/',
    site: 'design-milk.com',
    blurb: 'Modern interiors, furniture and objects, in quantity.',
    category: 'Interiors',
  },
  {
    name: 'Sight Unseen',
    url: 'https://www.sightunseen.com/feed/',
    site: 'sightunseen.com',
    blurb: 'Independent furniture and object design, and who is making it.',
    category: 'Interiors',
  },
  {
    name: 'Apartment Therapy',
    url: 'https://www.apartmenttherapy.com/main.rss',
    site: 'apartmenttherapy.com',
    blurb: 'Small-space living, storage and rooms on an actual budget.',
    category: 'Interiors',
  },
  {
    name: 'Remodelista',
    url: 'https://www.remodelista.com/feed/',
    site: 'remodelista.com',
    blurb: 'Considered renovation - kitchens, hardware and how it was done.',
    category: 'Interiors',
  },
  {
    name: 'Yellowtrace',
    url: 'https://www.yellowtrace.com.au/feed/',
    site: 'yellowtrace.com.au',
    blurb: 'Interiors and design, from Australia and further out.',
    category: 'Interiors',
  },
  {
    name: 'Elle Decor',
    url: 'https://www.elledecor.com/rss/all.xml',
    site: 'elledecor.com',
    blurb: 'Decorating, houses and the trade behind them.',
    category: 'Interiors',
  },
  {
    name: 'Architectural Digest',
    url: 'https://www.architecturaldigest.com/feed/rss',
    site: 'architecturaldigest.com',
    blurb: 'Houses and interiors, and the people who commissioned them.',
    category: 'Interiors',
    access: 'metered',
  },

  // ── Travel ──
  {
    name: 'Atlas Obscura',
    url: 'https://www.atlasobscura.com/feeds/latest',
    site: 'atlasobscura.com',
    blurb: 'Odd, wonderful and forgotten places, filed by correspondents worldwide.',
    category: 'Travel',
  },
  {
    name: 'Matador Network',
    url: 'https://matadornetwork.com/feed/',
    site: 'matadornetwork.com',
    blurb: 'Travel writing and practical ideas from people who went recently.',
    category: 'Travel',
  },

  // ── Food ──
  {
    name: 'Eater',
    url: 'https://www.eater.com/rss/index.xml',
    site: 'eater.com',
    blurb: 'Restaurant news, openings and where to eat, city by city.',
    category: 'Food',
  },
  {
    name: 'Saveur',
    url: 'https://www.saveur.com/feed/',
    site: 'saveur.com',
    blurb: 'Food journalism from around the world - recipes, history and places.',
    category: 'Food',
  },
  {
    name: 'The Takeout',
    url: 'https://thetakeout.com/feed',
    site: 'thetakeout.com',
    blurb: 'Food news with a joke in it, and real reporting underneath.',
    category: 'Food',
  },
  {
    name: 'Tasting Table',
    url: 'https://www.tastingtable.com/rss',
    site: 'tastingtable.com',
    blurb: 'Recipes, grocery finds and restaurant news, practical and quick.',
    category: 'Food',
  },

  // ── Business ──
  {
    name: 'CNBC',
    url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    site: 'cnbc.com',
    blurb: 'Markets and business news through the trading day.',
    category: 'Business',
  },
  {
    name: 'MarketWatch',
    url: 'https://www.marketwatch.com/rss/topstories',
    site: 'marketwatch.com',
    blurb: 'Market moves and what is supposedly behind them.',
    category: 'Business',
  },
  {
    name: 'WSJ Markets',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain',
    site: 'wsj.com',
    blurb: 'Wall Street Journal markets coverage.',
    category: 'Business',
    access: 'subscriber',
  },
  {
    name: 'Financial Times',
    url: 'https://www.ft.com/rss/home',
    site: 'ft.com',
    blurb: 'Global business and markets from the FT.',
    category: 'Business',
    access: 'subscriber',
  },
  {
    name: 'Bloomberg Markets',
    url: 'https://feeds.bloomberg.com/markets/news.rss',
    site: 'bloomberg.com',
    blurb: 'Markets, deals and the economy.',
    category: 'Business',
    access: 'metered',
  },
  {
    name: 'Fortune',
    url: 'https://fortune.com/feed/',
    site: 'fortune.com',
    blurb: 'Companies, executives and the money around them.',
    category: 'Business',
  },
  {
    name: 'Axios',
    url: 'https://api.axios.com/feed/',
    site: 'axios.com',
    blurb: 'The smart briefer - what happened, why it matters, in five minutes or less.',
    category: 'Business',
  },
  {
    name: 'Fast Company',
    url: 'https://www.fastcompany.com/rss.xml',
    site: 'fastcompany.com',
    blurb: 'Innovation, leadership and the design of working.',
    category: 'Business',
  },
  {
    name: 'Marginal Revolution',
    url: 'https://marginalrevolution.com/feed',
    site: 'marginalrevolution.com',
    blurb: 'Two economists arguing productively about everything.',
    category: 'Business',
  },
  {
    name: 'Noahpinion',
    url: 'https://noahpinion.substack.com/feed',
    site: 'noahpinion.substack.com',
    blurb: 'Noah Smith on economics and whatever else deserves an argument.',
    category: 'Business',
  },

  // ── Gaming ──
  {
    name: 'Rock Paper Shotgun',
    url: 'https://www.rockpapershotgun.com/feed',
    site: 'rockpapershotgun.com',
    blurb: 'PC games, written by people who clearly enjoy writing.',
    category: 'Gaming',
  },
  {
    name: 'Eurogamer',
    url: 'https://www.eurogamer.net/feed',
    site: 'eurogamer.net',
    blurb: 'Reviews, news and the occasional very good essay.',
    category: 'Gaming',
  },
  {
    name: 'Polygon',
    url: 'https://www.polygon.com/rss/index.xml',
    site: 'polygon.com',
    blurb: 'Games and the wider entertainment they sit in.',
    category: 'Gaming',
  },
  {
    name: 'PC Gamer',
    url: 'https://www.pcgamer.com/rss/',
    site: 'pcgamer.com',
    blurb: 'Hardware, patches and PC gaming news, in quantity.',
    category: 'Gaming',
  },
  {
    name: 'Game Developer',
    url: 'https://www.gamedeveloper.com/rss.xml',
    site: 'gamedeveloper.com',
    blurb: 'The business and craft of making games, from the people making them.',
    category: 'Gaming',
  },
  {
    name: 'Kotaku',
    url: 'https://kotaku.com/rss',
    site: 'kotaku.com',
    blurb: 'Games culture, reported by people who plainly play the things.',
    category: 'Gaming',
  },

  // ── Sports ──
  {
    name: 'BBC Sport',
    url: 'https://feeds.bbci.co.uk/sport/rss.xml',
    site: 'bbc.co.uk',
    blurb: 'Everything the BBC covers, which is most of it.',
    category: 'Sports',
  },
  {
    name: 'ESPN',
    url: 'https://www.espn.com/espn/rss/news',
    site: 'espn.com',
    blurb: 'US sport, top stories.',
    category: 'Sports',
  },
  {
    name: 'Guardian Sport',
    url: 'https://www.theguardian.com/sport/rss',
    site: 'theguardian.com',
    blurb: 'Sport with a bit more writing in it.',
    category: 'Sports',
  },
  {
    name: 'Sky Sports',
    url: 'https://www.skysports.com/rss/12040',
    site: 'skysports.com',
    blurb: 'Breaking sport news, heavy on football.',
    category: 'Sports',
  },
  {
    name: 'Defector',
    url: 'https://defector.com/feed',
    site: 'defector.com',
    blurb: 'Worker-owned sport and culture writing, with a sense of humour.',
    category: 'Sports',
    access: 'metered',
  },
  {
    name: 'CBS Sports',
    url: 'https://www.cbssports.com/rss/headlines/',
    site: 'cbssports.com',
    blurb: 'US headlines across the major leagues, all day.',
    category: 'Sports',
  },
  {
    name: 'Yahoo Sports',
    url: 'https://sports.yahoo.com/rss/',
    site: 'sports.yahoo.com',
    blurb: 'High-volume US coverage — scores, trades and transfers.',
    category: 'Sports',
  },

  // ── Health ──
  {
    name: 'STAT',
    url: 'https://www.statnews.com/feed/',
    site: 'statnews.com',
    blurb: 'Health, medicine and the business of both. Properly reported.',
    category: 'Health',
  },
  {
    name: 'KFF Health News',
    url: 'https://kffhealthnews.org/feed/',
    site: 'kffhealthnews.org',
    blurb: 'Non-profit newsroom on health policy and its costs.',
    category: 'Health',
  },
  {
    name: 'WHO News',
    url: 'https://www.who.int/rss-feeds/news-english.xml',
    site: 'who.int',
    blurb: 'World Health Organization releases and outbreak news.',
    category: 'Health',
  },

  // ── Cars ──
  {
    name: 'The Autopian',
    url: 'https://www.theautopian.com/feed/',
    site: 'theautopian.com',
    blurb: 'Cars written about by people who repair them badly and often.',
    category: 'Cars',
  },
  {
    name: 'Car and Driver',
    url: 'https://www.caranddriver.com/rss/all.xml/',
    site: 'caranddriver.com',
    blurb: 'Reviews, road tests and new model news.',
    category: 'Cars',
  },
  {
    name: 'Motor1',
    url: 'https://www.motor1.com/rss/news/all/',
    site: 'motor1.com',
    blurb: 'Industry and new car news, updated constantly.',
    category: 'Cars',
  },
];

// ── Is a directory site already followed? ──
//
// Not only "is its directory feed followed". A publisher usually has several
// feed addresses - Ars Technica's entry here is feeds.arstechnica.com, while
// following "arstechnica.com" by hand resolves to arstechnica.com/feed - and
// matching on the URL alone offered people a site they already had, in the
// first-run picker, the manager's Discover tab and Explore. So a subscription
// on the site's host counts too, but only where that host names one directory
// entry: BBC News and BBC Sport are both bbc.co.uk, and following one says
// nothing about the other. Mirrored in client utils/directoryFollow.

/** The host a site is known by: no scheme, port or path, and no www./feed(s)./rss. */
export function siteHostKey(raw: string): string {
  const host = raw.trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '');
  return host.replace(/^(?:www|feeds?|rss)\./, '');
}

const SITE_COUNTS = (() => {
  const m = new Map<string, number>();
  for (const f of SUGGESTED_FEEDS) m.set(siteHostKey(f.site), (m.get(siteHostKey(f.site)) ?? 0) + 1);
  return m;
})();

/**
 * The directory entry a subscription URL belongs to: its feed exactly, or the
 * one entry on its host. Undefined for anything else, including a feed on a
 * host the directory lists more than once.
 */
export function directoryEntryFor(url: string, canonical: (url: string) => string): SuggestedFeed | undefined {
  const key = canonical(url);
  const exact = SUGGESTED_FEEDS.find(f => canonical(f.url) === key);
  if (exact) return exact;
  const host = siteHostKey(url);
  return SITE_COUNTS.get(host) === 1 ? SUGGESTED_FEEDS.find(f => siteHostKey(f.site) === host) : undefined;
}

export function directoryFollowCheck(
  subscriptions: { url: string; siteDomain?: string | null }[],
  canonical: (url: string) => string,
): (f: SuggestedFeed) => boolean {
  const urls = new Set(subscriptions.map(s => canonical(s.url)));
  const hosts = new Set<string>();
  for (const s of subscriptions) {
    hosts.add(siteHostKey(s.url));
    if (s.siteDomain) hosts.add(siteHostKey(s.siteDomain));
  }
  return f => {
    if (urls.has(canonical(f.url))) return true;
    const k = siteHostKey(f.site);
    return SITE_COUNTS.get(k) === 1 && hosts.has(k);
  };
}
