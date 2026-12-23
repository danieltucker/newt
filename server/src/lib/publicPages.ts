// The fixed public pages, other than `/` itself: the tour, one page per feature,
// self-hosting and the recent posts.
//
// Listed on the server because two documents need them: the sitemap, and the
// crawlable copy of the front page, whose own navigation exists only once
// script has run. The feature slugs are marketing/sections.ts's on the client;
// publicPages.test.ts reads that file and fails if the two drift apart.

export interface PublicPage {
  path: string;
  label: string;
}

export const PUBLIC_PAGES: readonly PublicPage[] = [
  { path: '/about', label: 'What is Newt?' },
  { path: '/features/sites', label: 'Follow sites and pick favorites' },
  { path: '/features/feeds', label: 'One feed, newest first' },
  { path: '/features/explore', label: 'Explore sites to follow' },
  { path: '/features/reading', label: 'A reading list that fits your time' },
  { path: '/features/notes', label: 'Notes' },
  { path: '/features/blog', label: 'Write posts of your own' },
  { path: '/features/together', label: 'Read together' },
  { path: '/features/ask', label: 'Ask your feeds a question' },
  { path: '/recent', label: 'Recent posts by people on Newt' },
  { path: '/self-hosting', label: 'Host your own Newt' },
];
