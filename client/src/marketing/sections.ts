// The eight things Newt is, written once and used everywhere: the nav menu, the
// landing page's feature stripes, the cross-link strips, and a full page each.
//
// Every section carries a `tint`. It is not decoration - it is how a visitor
// knows which of the eight they are reading without checking the heading: the
// kicker, the glow behind the screenshot, the nav dot, the tick marks and the
// band washes on that section's page all come from this one color.
//
// Order is the argument (v2.0): the reader first (sites, the feed, finding
// more), then the things that make it more useful (the reading list, notes,
// posts, the people), and Ask last, since it is the one that needs a model the
// reader brings. `landing.flip` alternates down that order so the screenshots
// zigzag on the landing page; keep it alternating if a section moves.

export interface ShotSpec {
  id: string;
  /** What to name the file, and what the frame calls itself while empty. */
  title: string;
  /** Pixel size to capture at - 2x these for a retina asset. */
  size: string;
  /** Everything that must be on screen for the shot to make its point. */
  capture: string[];
  /** Set to '/shots/<file>.png' once taken. */
  src?: string;
}

/** One step in the three-beat "how it goes" strip on a section page. */
export interface Step {
  title: string;
  body: string;
}

/** A situation, told as a person rather than as a feature list. */
export interface UseCase {
  /** Who this is - a role or a habit, not a name. */
  who: string;
  /** The problem, in their words. */
  problem: string;
  /** What they do in Newt instead. */
  answer: string;
}

export interface Section {
  /** URL segment: /features/<slug> */
  slug: string;
  /** Label in the nav menu and cross-link strips. */
  nav: string;
  /** The uppercase mono kicker above every heading on the section. */
  kicker: string;
  /** Hex, not a token: these are fixed brand colors in both themes. */
  tint: string;
  /** One line, for the nav menu and the cross-link cards. */
  blurb: string;

  /** The landing page's stripe. */
  landing: {
    title: string;
    body: string;
    points: string[];
    /** Screenshot on the left instead of the right. */
    flip?: boolean;
  };

  /** The section's own page. */
  page: {
    title: string;
    lede: string;
    /** Pulled out large on a dark band - the one sentence to remember. */
    statement: string;
    steps: Step[];
    useCases: UseCase[];
    details: { title: string; body: string }[];
  };

  shot: ShotSpec;
}

export const SECTIONS: Section[] = [
  // ── Sites & favorites ───────────────────────────────────────────────
  // Was Bookmarks until v2.0. /features/bookmarks still opens this page (see
  // SLUG_ALIASES in utils/marketingUrl), because that address has been linked.
  {
    slug: 'sites',
    nav: 'Sites',
    kicker: 'Sites & favorites',
    tint: '#9B8CFF',
    blurb: 'Follow a site, file it in a folder, star the ones that matter.',
    landing: {
      title: 'Your sites, where you can see them',
      body:
        'Follow a site by its address and Newt finds its feed. File sites into folders in colors ' +
        'you can tell apart, and star the handful you would read every day: favorites get a tile ' +
        'grid of their own at the top of the sidebar and more room in the feed. Coming from ' +
        'another reader? Bring your OPML file.',
      points: ['Follow any site with a feed', 'Folders in your colors', 'Favorites get more of the page', 'OPML in and out'],
    },
    page: {
      title: 'The sites you read, laid out like you meant it',
      lede:
        'A reader is only as good as the list behind it. Newt makes that list something you look ' +
        'at rather than a settings screen: every site you follow is a tile with its own icon and ' +
        'color, filed where you put it, and the few you care most about sit at the top, where ' +
        'your eye lands first.',
      statement:
        'You choose the sites. Newt makes sure the ones you starred are the ones you see.',
      steps: [
        {
          title: 'Follow a site',
          body:
            'Paste its address. Newt reads the page for its RSS or Atom feed and follows that. ' +
            'If a site has no feed, Newt says so, rather than adding something that will never ' +
            'show you anything.',
        },
        {
          title: 'File it',
          body:
            'Folders hold sites, in whatever grouping you think in: work, news, the friends who ' +
            'still blog. Click a folder to open it in place, and click a site to visit it.',
        },
        {
          title: 'Star the few',
          body:
            'Favorites get a tile grid at the top of the sidebar, a band of their own on Today, and ' +
            'bigger cards in the feed. Starring is a view, not a move: a favorite still lives in ' +
            'its folder.',
        },
      ],
      useCases: [
        {
          who: 'The person with the morning six',
          problem:
            'The same six sites every morning, opened one at a time to see whether any of them ' +
            'has posted.',
          answer:
            'They are the six favorites. One page shows their tiles and the newest from each, so ' +
            'the morning check is one look instead of six tabs.',
        },
        {
          who: 'Someone leaving another reader',
          problem:
            'Four hundred subscriptions in a reader they stopped opening, and no wish to type any ' +
            'of them again.',
          answer:
            'Export OPML there and import it here. Folders come across as folders, and anything ' +
            'without a working feed is listed rather than silently dropped.',
        },
        {
          who: 'Anyone mid-project',
          problem:
            'Twenty sites worth watching for three weeks, and then never again.',
          answer:
            'A folder for the project. When it ends, delete the folder: its sites fall back to ' +
            'Unsorted rather than vanishing, so nothing goes before you say so.',
        },
      ],
      details: [
        {
          title: 'Feeds found for you',
          body:
            'Declared feed links first, then the usual paths. A YouTube channel or a GitHub ' +
            'profile works from its ordinary address.',
        },
        {
          title: 'Colors you pick',
          body: 'Folders and sites each take a color, so a glance tells you where you are.',
        },
        {
          title: 'Edit from the row',
          body: 'Rename, refile, favorite or unfollow from the ··· menu on the site itself.',
        },
        {
          title: 'OPML both ways',
          body: 'Import from any reader that exports OPML, and export yours whenever you like. The list is yours.',
        },
      ],
    },
    shot: {
      id: 'sites',
      title: 'Sites, folders and favorites',
      size: '1200 × 800',
      capture: [
        'The favorites tile grid at the top of the sidebar',
        'Two or three color-coded folders, one of them open',
        'The feed beside it, with favorites given more room',
      ],
      src: '/shots/sites.png',
    },
  },

  // ── Feeds ───────────────────────────────────────────────────────────
  {
    slug: 'feeds',
    nav: 'Feeds',
    kicker: 'Feeds',
    tint: '#5BC8E6',
    blurb: 'Everything you follow, newest first, in one visual feed.',
    landing: {
      title: 'A feed that reads like a magazine',
      body:
        'Everything from the sites you follow arrives in one feed, in the order it was ' +
        'published, with the artwork it was published with. Lay it out as a magazine, as cards ' +
        'or as a plain list, narrow it to a folder, a site or a topic, and let it mark things ' +
        'read as you scroll past them.',
      points: ['Magazine, cards or list', 'Newest first, never ranked', 'Unread counts per site', 'Star a tag to flag matches'],
      flip: true,
    },
    page: {
      title: 'Every site you follow, in the order it happened',
      lede:
        'The sites you like still publish. They just have no way to reach you, because the ' +
        'timeline that used to carry them now decides who sees what. Newt goes back to the ' +
        'plumbing: you say which sites matter, and each one gets to tell you when it has ' +
        'posted, in the order it posted, not in the order anything ranked it.',
      statement:
        'A feed you assembled by hand, in the order it happened. No ranking, and nothing you ' +
        'didn’t ask for.',
      steps: [
        {
          title: 'Follow a few sites',
          body:
            'From the directory on your first visit, from Explore, or by pasting an address. ' +
            'Nothing is followed until you pick it.',
        },
        {
          title: 'Read the feed',
          body:
            'New articles land newest first. Open one to read it in Newt with its discussion ' +
            'underneath, or follow the headline out to the site that wrote it.',
        },
        {
          title: 'Narrow it when you want to',
          body:
            'A folder, one site, your favorites, a tag you starred, or only what you haven’t ' +
            'read. The filters sit in one bar above the feed.',
        },
      ],
      useCases: [
        {
          who: 'Anyone who follows small sites',
          problem:
            'The blogs and independents worth reading post twice a month, have no newsletter, ' +
            'and vanish from every feed that ranks by engagement.',
          answer:
            'Two posts a month is two cards in the feed. Nothing has to be popular to reach you; ' +
            'it only has to be something you chose.',
        },
        {
          who: 'Someone following a beat',
          problem:
            'Six outlets cover the thing they care about, and checking all six daily is a chore ' +
            'nobody keeps up for long.',
          answer:
            'One folder, six sites, one feed in date order. Star the tags you’re watching and ' +
            'matching stories flag themselves.',
        },
        {
          who: 'The lapsed feed-reader user',
          problem:
            'They loved RSS, then stopped opening the app, and now there are 4,000 unread items ' +
            'in a tab they never visit.',
          answer:
            'The feed is a page worth opening, artwork and all, and unread is counted per site, ' +
            'so one busy publication doesn’t bury the rest.',
        },
      ],
      details: [
        {
          title: 'Three layouts',
          body: 'Magazine leads with big cards and artwork, Cards is even-handed, and List is a plain queue.',
        },
        {
          title: 'Read as you scroll',
          body: 'Articles you scroll past are marked read. Turn that off if you would rather mark them yourself.',
        },
        {
          title: 'A discussion on every article',
          body: 'Open an article and its comments come with it, along with the posts people here wrote about it.',
        },
        {
          title: 'Straight to the publisher',
          body:
            'Headlines open the site that wrote them. The point of the feed is to get you there, ' +
            'so the traffic goes where the work was done.',
        },
      ],
    },
    shot: {
      id: 'feeds',
      title: 'The feed',
      size: '1200 × 800',
      capture: [
        'The feed in magazine layout, with real headlines and artwork',
        'At least two unread indicators',
        'A favorited tag chip, so the gold is visible',
      ],
      src: '/shots/feeds.png',
    },
  },

  // ── Explore ─────────────────────────────────────────────────────────
  {
    slug: 'explore',
    nav: 'Explore',
    kicker: 'Explore',
    tint: '#F2D45C',
    blurb: 'Find sites and writers you don’t follow yet.',
    landing: {
      title: 'Find the next site worth following',
      body:
        'Search everything people here read, not only your own feeds. Articles from sites come ' +
        'first, then posts by people you follow, then everyone else. Every site in the results ' +
        'has a Follow button, and with nothing typed, Explore is a directory of sites to start ' +
        'from, by category.',
      points: ['Search the whole instance', 'Sites first, then people', 'Follow from the result', 'A directory by category'],
    },
    page: {
      title: 'A way in to things you didn’t know to follow',
      lede:
        'A reader you fill by hand has one weakness: you can only follow what you already know ' +
        'about. Explore is the other half. Search it and it answers from the sites people here ' +
        'read and the posts people here write, with the sites first and a Follow button on ' +
        'every result.',
      statement:
        'Search for a subject. Leave with a site.',
      steps: [
        {
          title: 'Search for something',
          body:
            'A subject, a name, a phrase. Explore looks through articles from the sites people ' +
            'here read and the posts people here write.',
        },
        {
          title: 'Read the tiers',
          body:
            'Articles from sites come first, then posts by people you follow, then posts by ' +
            'everyone else you’re allowed to see. Each tier has a heading, so you know which ' +
            'one you’re in.',
        },
        {
          title: 'Follow from the result',
          body:
            'Follow site opens the usual dialog, already filled in. A post carries its author’s ' +
            'follow button.',
        },
      ],
      useCases: [
        {
          who: 'Someone new to a subject',
          problem:
            'They know what they want to read about, and not who writes about it well.',
          answer:
            'One search shows which sites have been covering it lately. Follow the two that keep ' +
            'coming up.',
        },
        {
          who: 'A brand-new account',
          problem:
            'An empty reader on day one, and no idea where to start.',
          answer:
            'With nothing typed, Explore is the directory: sites checked by hand, by category, ' +
            'each one a click from your feed.',
        },
        {
          who: 'Someone who liked a post',
          problem:
            'They read one good post here and want more like it.',
          answer:
            'Search the subject, and the posts tiers show who else here is writing about it, ' +
            'with a follow button on each.',
        },
      ],
      details: [
        {
          title: 'Only vetted sites',
          body:
            'Explore searches the directory, the sites you follow, and sites at least two people ' +
            'here follow. One account can’t push a feed into everyone’s results.',
        },
        {
          title: 'Visibility holds',
          body: 'Friends-only posts reach friends only, drafts never appear, and blocks work both ways.',
        },
        {
          title: 'Yours are marked',
          body: 'Results from sites you already follow say Following, so the new ones stand out.',
        },
        {
          title: 'The directory, by category',
          body:
            'Tech, news, science, design and more, every entry fetched and checked before it was ' +
            'added. Paywalled sites are labeled as such.',
        },
      ],
    },
    shot: {
      id: 'explore',
      title: 'Explore',
      size: '1200 × 800',
      capture: [
        'A search with results in at least two tiers',
        'The tier headings visible',
        'Follow site buttons on the article results',
      ],
      src: '/shots/explore.png',
    },
  },

  // ── Reading list ────────────────────────────────────────────────────
  {
    slug: 'reading',
    nav: 'Reading list',
    kicker: 'Reading list',
    tint: '#F2A65A',
    blurb: 'Saved for later, and actually findable later.',
    landing: {
      title: 'The articles you meant to get to',
      body:
        'Save anything with a tag, a note to yourself, and an honest read-time estimate - so ' +
        '"I’ll read this later" becomes a plan rather than a lie. Lays out as a magazine, ' +
        'as cards, or as a plain list, depending on how much you want to be tempted.',
      points: ['Tags and personal notes', 'Read-time estimates', 'Magazine / cards / list', 'Keep it in the Library'],
      flip: true,
    },
    page: {
      title: '“I’ll read this later” - and this time you do',
      lede:
        'Everything you saved this year is technically still saved. It is also unsorted, ' +
        'untitled and unfindable, which is the same as gone. Newt gives the pile a shape: a ' +
        'tag, a line of your own about why you kept it, and an honest estimate of what it will ' +
        'cost you to actually read it.',
      statement:
        'Saving something is a promise to yourself. This is the part of Newt that helps you keep it.',
      steps: [
        {
          title: 'Save it with a reason',
          body:
            'A tag and a note, written in the two seconds while you still remember why you ' +
            'wanted it. That note is what makes the article findable in March.',
        },
        {
          title: 'Read it when there’s time',
          body:
            'Every card carries a read-time estimate, so a ten-minute gap has ten-minute ' +
            'options and you stop opening the 45-minute piece by accident.',
        },
        {
          title: 'Shelve what you want to keep',
          body:
            'Finished articles worth keeping go to the Library, sorted into folders of your ' +
            'own. Folders contain; tags describe. Both, because they do different jobs.',
        },
      ],
      useCases: [
        {
          who: 'The lunchtime saver',
          problem:
            'Long pieces get found on a phone at the worst possible moment and are never seen ' +
            'again.',
          answer:
            'Newt is a website, so it’s the same list on the phone and on the desk. Save it at ' +
            'lunch, and it’s waiting in Newt that evening.',
        },
        {
          who: 'Someone researching something',
          problem:
            'Thirty sources for one piece of work, in a bookmark folder with no notes, so every ' +
            'one has to be reopened to remember what it was for.',
          answer:
            'A Library folder for the project, a tag for the sub-topic, and your own note on each ' +
            'one saying what it proves. The folder becomes the bibliography.',
        },
        {
          who: 'The person with 300 open tabs',
          problem:
            'Tabs are the reading list, the laptop fan knows it, and closing one still feels ' +
            'like deleting it.',
          answer:
            'Save the tab, close the tab. It’s in Newt now, with a note about why - ' +
            'which is more than the tab was telling you.',
        },
      ],
      details: [
        {
          title: 'Three layouts',
          body:
            'Magazine leads with one big card and artwork. Cards is even-handed. List is a ' +
            'plain queue for when you want to work through it rather than browse it.',
        },
        {
          title: 'Tags cut across',
          body: 'One item, one folder, as many tags as it earns. Tags are how you find the thread that runs through several folders.',
        },
        {
          title: 'The Library is yours alone',
          body: 'It is never fetched for another visitor and has no visibility setting to get wrong. Its absence is the guarantee.',
        },
        {
          title: 'Unsorted is a real place',
          body: 'An item with no folder isn’t broken - it’s unsorted, it says so, and deleting a folder drops its articles there rather than deleting them.',
        },
      ],
    },
    shot: {
      id: 'reading',
      title: 'The reading list',
      size: '1200 × 900',
      capture: [
        'Magazine layout - one feature card plus standards',
        'Tags visible on at least one card',
        'The read-time estimates showing',
      ],
      src: '/shots/reading.png',
    },
  },

  // ── Notes ───────────────────────────────────────────────────────────
  {
    slug: 'notes',
    nav: 'Notes',
    kicker: 'Notes',
    tint: '#36D6A6',
    blurb: 'A writing surface one keystroke from your feed.',
    landing: {
      title: 'Type / and keep going',
      body:
        'A proper writing surface one keystroke from your feed: folders, headings, to-dos, tables, ' +
        'code blocks, images you can paste straight in. Reference a saved article or one of your ' +
        'own posts and it embeds as a card. Delete something and it waits fifteen days before it ' +
        'means it.',
      points: ['Slash commands', 'Folders and search', 'To-dos, tables, code, images', 'Recently deleted'],
    },
    page: {
      title: 'The nearest place to write something down',
      lede:
        'Most notes die in the gap between having a thought and finding somewhere to put it. ' +
        'Newt closes the gap: the writing surface comes down over whatever you were reading, ' +
        'one keystroke away, with folders and search for when the note turns out to have been ' +
        'worth keeping.',
      statement:
        'The best place to write something down is right next to the thing that gave you the idea.',
      steps: [
        {
          title: 'Open it from wherever you are',
          body: 'The notes console comes down over the page. Nothing loads, nothing navigates, and what you were doing is still there behind it.',
        },
        {
          title: 'Type / for anything structural',
          body: 'Headings, to-do lists, tables, code blocks, dividers, images pasted straight from the clipboard. The menu filters as you type.',
        },
        {
          title: 'Reference what you’ve saved',
          body: 'Point a note at an article from your reading list and it embeds as a card - title, source and link - rather than a bare URL you’ll have to decode later.',
        },
      ],
      useCases: [
        {
          who: 'Someone keeping a work log',
          problem:
            'What happened this week is spread over a chat app, a ticket tracker and memory, ' +
            'and the memory part is not going well.',
          answer:
            'A note per week, in a folder for the year. To-dos for what’s open, headings for ' +
            'what shipped, and it’s all searchable when the review comes round.',
        },
        {
          who: 'A writer with a half-idea',
          problem:
            'The idea arrives mid-browse, and by the time a document is open it has gone.',
          answer:
            'One keystroke, a heading, three lines. Later, one button turns it into a post ' +
            'without leaving Newt - the reference cards come with it, and the note stays put.',
        },
        {
          who: 'The reluctant deleter',
          problem:
            'Deleting a note requires certainty they do not have, so nothing is ever deleted ' +
            'and the list is unusable.',
          answer:
            'Deleted notes sit in Recently Deleted for fifteen days. Delete freely; the safety ' +
            'net is the point.',
        },
      ],
      details: [
        {
          title: 'Folders and search',
          body: 'Folders for the notes you keep, search for the ones you forgot you kept.',
        },
        {
          title: 'Real blocks',
          body: 'To-dos that tick, tables you can fill in, code blocks that keep their whitespace, images pasted inline.',
        },
        {
          title: 'Find and replace',
          body: 'For when a name changed halfway through, or the note is longer than you meant it to be.',
        },
        {
          title: 'Fifteen days of grace',
          body: 'Recently Deleted keeps what you removed, and empties itself so you never have to.',
        },
      ],
    },
    shot: {
      id: 'notes',
      title: 'The notes console',
      size: '1400 × 900',
      capture: [
        'Console open over the dimmed feed',
        'The slash command menu open, mid-list',
        'A note with a heading, a to-do or two, and a reference card',
      ],
      src: '/shots/notes.png',
    },
  },

  // ── Posts ───────────────────────────────────────────────────────────
  // Called "Posts" throughout the app, and here. The word "blog" still earns its
  // place on this page and nowhere else: it is the fastest way to tell a visitor
  // what they are looking at, and what they get is a blog in every respect that
  // matters - an address, an archive, followers, an RSS feed.
  //
  // The slug stays 'blog'. /features/blog is a public URL that has been linked
  // to; renaming it would break those links to buy nothing a visitor can see.
  {
    slug: 'blog',
    nav: 'Posts',
    kicker: 'Posting',
    tint: '#E88BC8',
    blurb: 'A place to publish that’s yours, at your own address.',
    landing: {
      title: 'Publish, or just think out loud',
      body:
        'Every account can post. It works the way a blog does - your own address, an archive, ' +
        'readers who follow you - and posts can be public, friends-only, or private, where ' +
        'private doubles as your drafts folder. Every post carries its own comment thread.',
      points: ['Public, friends-only, private', 'Drafts are just private posts', 'Cover images', 'Followers'],
      flip: true,
    },
    page: {
      title: 'Everyone can post. Use it or don’t.',
      lede:
        'It’s a blog, in every way that matters: your own address, your own archive, and an RSS ' +
        'feed anyone can follow. We just call them posts. Writing in public has become a ' +
        'business decision - pick a platform, pick an audience strategy, post at the right hour. ' +
        'Newt’s version is smaller and older than that. You have an address, you write at it, ' +
        'and the people who wanted to read you can.',
      statement:
        'One writing surface, three audiences: everyone, your friends, or nobody but future you.',
      steps: [
        {
          title: 'Write it',
          body:
            'The same editor as your notes, given a cover image and a title. Start it as a note ' +
            'and finish it as a post if that’s how the thought arrives.',
        },
        {
          title: 'Choose who it’s for',
          body:
            'Public, friends-only, or private. Private is also where drafts live, so there is no ' +
            'second place to check for the half-finished ones.',
        },
        {
          title: 'It gets an address',
          body:
            'newt.page/u/you/the-post-title. Send that to anyone; it opens for them whether or ' +
            'not they have an account.',
        },
      ],
      useCases: [
        {
          who: 'The occasional essayist',
          problem:
            'Four posts a year doesn’t justify a static site generator, a domain, and an ' +
            'afternoon of fighting a build.',
          answer:
            'It’s already there, attached to the account. Write the post, make it public, send ' +
            'the link. Four times a year is a perfectly good rate.',
        },
        {
          who: 'Someone keeping a journal',
          problem:
            'They want to write regularly with no intention of anyone reading it, and every ' +
            'tool for this treats publishing as the goal.',
          answer:
            'Private posts. Same editor, same archive, same search - visible to nobody. If one ' +
            'of them turns out to be worth sharing, change one setting.',
        },
        {
          who: 'A person with a small circle',
          problem:
            'The update is for about nine people, and putting it on a public timeline for them ' +
            'means putting it in front of everyone else too.',
          answer:
            'Friends-only. The nine see it on their side of Newt; nobody else knows it exists.',
        },
      ],
      details: [
        {
          title: 'Drafts are private posts',
          body: 'One list, one editor, one place to look. Publishing is a change of visibility, not a migration.',
        },
        {
          title: 'Cover images',
          body: 'A post with artwork looks like something. It carries through to the card wherever the post is linked.',
        },
        {
          title: 'Followers',
          body: 'People can follow you and see new posts as they land, in the order you published them - by RSS, like any blog.',
        },
        {
          title: 'Comments underneath',
          body: 'Every post carries its own thread, with the same three visibility levels as the rest of Newt.',
        },
      ],
    },
    shot: {
      id: 'blog',
      title: 'A published post',
      size: '1200 × 900',
      capture: [
        'A real post with a hero image and a byline',
        'A reference card embedded in the body',
        'The comment thread started underneath',
      ],
      src: '/shots/blog.png',
    },
  },

  // ── Together ────────────────────────────────────────────────────────
  {
    slug: 'together',
    nav: 'Together',
    kicker: 'Together',
    tint: '#7FA8FF',
    blurb: 'Profiles, friends, and a thread on anything you read.',
    landing: {
      title: 'Talk about what you read',
      body:
        'Comment on any article, anywhere. Threads hang off the article’s own URL, so the ' +
        'conversation you started from an RSS card is the same one you find on the saved copy ' +
        'a month later. Say it publicly, to friends only, or to nobody but future you.',
      points: ['Threads on any URL', 'Three visibility levels', 'Friend requests', 'Block and report'],
    },
    page: {
      title: 'The conversation lives with the article',
      lede:
        'The good discussion about a piece is somewhere else, on a site that gets the traffic ' +
        'and the writer doesn’t. Newt attaches the thread to the article’s own URL instead - so ' +
        'wherever you meet that link again, the conversation is already there.',
      statement:
        'A thread belongs to the thing it’s about, not to the platform that happened to host it.',
      steps: [
        {
          title: 'Comment from wherever you found it',
          body:
            'From an RSS headline, from a saved article, from a post. It’s the same thread ' +
            'either way, because the URL is what identifies it.',
        },
        {
          title: 'Pick who hears it',
          body:
            'Public, friends-only, or private. A private comment is a note to yourself stapled ' +
            'to the article, which is a surprisingly good way to read.',
        },
        {
          title: 'Find it again a month later',
          body:
            'Open the article from anywhere in Newt and the thread comes with it - yours and ' +
            'everyone else’s, in the order it was said.',
        },
      ],
      useCases: [
        {
          who: 'A few friends who read the same things',
          problem:
            'The link gets pasted into a group chat, gets six replies, and is unfindable by the ' +
            'following week.',
          answer:
            'Friends-only comments on the article itself. Next time any of you opens that link, ' +
            'the conversation is on it.',
        },
        {
          who: 'The margin-note reader',
          problem:
            'They argue with articles in their head and have nowhere to put it.',
          answer:
            'Private comments. Nobody sees them, they’re attached to the piece forever, and ' +
            'they’re there when you reread it.',
        },
        {
          who: 'Someone who wants a smaller internet',
          problem:
            'Public comment sections are a reason to close the tab.',
          answer:
            'You see your friends and the people you followed. Blocking is mutual and complete, ' +
            'and reports go to a human.',
        },
      ],
      details: [
        {
          title: 'Profiles',
          body: 'Your posts, your comments and your friends in one place, at an address you can hand to someone.',
        },
        {
          title: 'Friend requests',
          body: 'Two-way, so "friends-only" means a set of people you both agreed on.',
        },
        {
          title: 'Blocking is a wall',
          body: 'Not a mute. Blocked accounts and yours become invisible to one another in both directions.',
        },
        {
          title: 'Reporting goes somewhere',
          body: 'Reports land in a queue an administrator actually works through.',
        },
      ],
    },
    shot: {
      id: 'social',
      title: 'Profiles and friends',
      size: '1200 × 800',
      // The first two bullets cannot both be true of one frame: ProfilePage
      // renders the Friends tab only when `profile.isSelf`, and the Follow
      // button only when it isn't. The shot taken is somebody else's view of
      // Maren — avatar, posts, Follow un-followed — which is the outward-facing
      // half, and the half this section is arguing for. The nested thread is
      // carried by the blog shot above. `/shots/social-friends.png` is the
      // other reading (own profile, Friends tab) if you'd rather lead with it.
      capture: [
        'A profile with an avatar, a few posts and the Friends tab',
        'The Follow button in its un-followed state',
        'A comment thread with two or three replies nested',
      ],
      src: '/shots/social.png',
    },
  },

  // ── Ask ─────────────────────────────────────────────────────────────
  // Last on purpose: it is the one section that needs something the reader
  // brings (a model), and the reader idea stands without it.
  {
    slug: 'ask',
    nav: 'Ask',
    kicker: 'Ask',
    tint: '#FF8A7A',
    blurb: 'Questions about what you read, answered by your own model.',
    landing: {
      title: 'Ask about what you’re reading',
      body:
        'Connect a model you already pay for, and Ask answers questions about an article or ' +
        'about your feeds as a saved thread you can come back to. Nothing is sent anywhere ' +
        'until you connect one, and every answer lists the articles it was given.',
      points: ['Bring your own model', 'Threads you keep', 'Sources on every answer', 'Share a thread, or don’t'],
      flip: true,
    },
    page: {
      title: 'Questions about your reading, answered from your reading',
      lede:
        'Some articles leave you with a question the article doesn’t answer. Ask is where you ' +
        'take it: a saved thread with the article attached, answered by a model you connected ' +
        'and grounded in what your own feeds have published. It is off until you turn it on.',
      statement:
        'A thread, not a chat window. Ask today, come back to it next week.',
      steps: [
        {
          title: 'Connect a model',
          body:
            'An API key from Claude, ChatGPT or any OpenAI-compatible endpoint. Keys are stored ' +
            'encrypted and used only for your own questions.',
        },
        {
          title: 'Ask from anywhere',
          body:
            'Every article has an Ask button that starts a thread with that piece attached. Or ' +
            'type /ask in the search bar.',
        },
        {
          title: 'Keep the thread',
          body:
            'Threads are saved. Rename them, come back to them, and share one if it is worth ' +
            'someone else reading.',
        },
      ],
      useCases: [
        {
          who: 'The reader with a follow-up question',
          problem:
            'An article mentions a study in passing, and they want to know more than the ' +
            'article says.',
          answer:
            'Ask from the article. The thread starts with the piece as context, and every answer ' +
            'lists what it was given.',
        },
        {
          who: 'Someone catching up',
          problem:
            'A week away, a hundred unread, and one subject they actually care about.',
          answer:
            'Ask what their feeds said about it this week. The answer is drawn from articles in ' +
            'their own feed, and names them.',
        },
        {
          who: 'A writer',
          problem:
            'They want to argue with an idea before writing about it.',
          answer:
            'A thread with the article attached, saved, and still there when they sit down to ' +
            'write the post.',
        },
      ],
      details: [
        {
          title: 'Your model, your bill',
          body: 'Claude, ChatGPT, or any endpoint that speaks the OpenAI API. Newt doesn’t resell a model.',
        },
        {
          title: 'Sources kept',
          body: 'Every answer records the articles it was given, and they stay listed after they age out of the feed.',
        },
        {
          title: 'Private by default',
          body: 'A thread is yours alone until you share it. A shared thread can be read by anyone with the link, and can’t spend your money.',
        },
        {
          title: 'Proofread, too',
          body: 'The same model can read a post over before you publish it.',
        },
      ],
    },
    shot: {
      id: 'ask',
      title: 'An Ask thread',
      size: '1200 × 900',
      capture: [
        'A thread with a question and an answer',
        'What it started from, at the top',
        // Taken at the shared address, which shows the transcript and the
        // source but not each answer's list of articles; see shots.mjs.
      ],
      src: '/shots/ask.png',
    },
  },
];

export const SECTION_BY_SLUG: Record<string, Section> =
  Object.fromEntries(SECTIONS.map(s => [s.slug, s]));

/** The whole app in one shot, for the top of the landing page. */
export const HERO_SHOT: ShotSpec = {
  id: 'hero',
  title: 'The whole reader',
  size: '1600 × 1000',
  capture: [
    'Dark theme, sidebar open: the favorites grid and a folder or two',
    'The feed in magazine layout, with artwork and a couple of unread dots',
    'The reading list launcher, with a count on it',
    'Search bar empty - it is the first thing the eye lands on',
  ],
  src: '/shots/hero.png',
};
