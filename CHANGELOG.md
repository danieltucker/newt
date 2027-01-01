# Changelog

Notable changes to Newt, newest first.

## v2.8.1 - The word of the day gets its own place, a feed that holds still, and a reading graph that counts reading

**2026-12-31**

**The word of the day has somewhere to be.** It sat between the lead story and
the next one, where it read as part of the feed. On a wide screen it is a card
in the rail now; on anything narrower it is one line under the greeting, and
pressing either opens the whole entry: what it means, where it comes from, a
button that says it aloud, Share, and the last thirty days' words. When
something you follow has used the word in the past week, the sentence is there
with a link to the article. Save to Notes makes a note of it.

**The reading graph counts articles you opened.** It was counting the feed's read
marks, and a story is marked read by scrolling past it or by Mark all read, so a
day of skimming came out as two thousand articles. It counts an article once
now, on the day you first followed it to its site, read it in Newt or marked it
done. In the Reader view, a story left open for ten seconds counts as well. The
feed's own read marks work as they did.

**Cards stay where they are while the feed loads.** Mosaic packed its cards afresh
whenever one changed size. A picture that failed to load made its card shorter,
and every card after it was dealt out again: the story you were reading could
jump most of a screen with nothing touched. A card keeps its column now, and a
missing picture leaves its frame behind instead of giving the space back. In
Paper, loading more no longer re-edits the front page above you; later stories
go on the end.

### Upgrading a self-hosted instance

One migration, which adds a table and rewrites nothing. It rebuilds what reading
history it can from article clicks (kept for 90 days) and from the reading list.
Older days will look much emptier than they did, and days before that may be
blank: the old rows can't say which stories were opened.

## v2.8.0 - The cosmic newt, a dark mode to match, videos that play in posts, and an Ask you can leave

**2026-12-31**

**The newt has stars on it.** The mark is the cosmic newt now: the same animal
in the same curl, indigo with a scatter of gold. It is everywhere the green one
was - the wordmark, the button in the corner, Ask, the end of the feed - and the
browser tab and home-screen icons are its tile, a dark square that carries its
own ground. A bare indigo newt on a dark tab strip nearly vanished.

**Dark mode is a night sky rather than a pond at midnight.** Navy ground, indigo
chips, and starlight gold where fern used to be: the page you are on, unread
dots, links. Orange is still the one thing to press. The reading graph runs
indigo up to gold. The light theme keeps its paper and its fern, and so does
every account's accent setting: the first choice is called Starlight in the dark
and Fern in the light, and nobody has to pick again.

**Today has a word of the day.** It sits under the lead story: the word, how to
say it, what it means. It comes from a list that ships with Newt rather than
from a model, because most accounts have no model and a made-up definition is
worse than none. Everybody gets the same word on the same date, and it turns
over at your own midnight. Settings → Appearance turns it off.

**YouTube links play where they are.** A video in a post was a card with
YouTube's logo on it, because that is what YouTube shows a server that asks. It
is the video's own picture with a play button now, and pressing it plays the
video in the post. That goes for a reference card and for a link on a line of
its own, in posts and comments already written as well as new ones; a link in
the middle of a sentence stays a link. Opening a video from your feed puts the
player at the top of the reader. Nothing loads from YouTube except that picture
until you press play, and then it is their no-cookie player.

**The reading graph answers for each day.** Hover a square, tap it, or walk the
grid with the arrow keys, and it says how many articles and about how long they
ran to. The minutes are the same estimate every card carries; Newt does not time
you. Pressing the grid used to open the year, which now has a button of its own.

**Sharing an Ask is a link and a switch.** It was a transcript to read through,
three audiences to choose between and a button to commit, with the link
appearing afterwards. Now the link is at the top and Public is a switch beside
it. The reason for all the ceremony was real - an answer can quote your private
notes back at you - so that is one plain line in the dialog, with every message
a press away. Friends-only is no longer offered; a conversation already shared
that way stays that way until you change it.

**Asking about an article no longer strands you.** This was several faults that
met on a phone. While the conversation was being created the page showed an
empty Ask, as though the press had missed. Going Home in that moment worked for a
second, and then the finished request took you back to Ask. From a shared link,
the article stayed open on top of the conversation it had started. Pressing Ask
a second time on the same article did nothing. Back stopped at the article's
address with the feed drawn under it. And with the tab bar standing down in a
conversation, nothing on the screen led out. The question appears the moment it
is asked now, an ask you have walked away from leaves you alone (it is in your
chats), the reader closes when you press Ask, Back goes to where you were
reading, and a back arrow leads to all your chats. A failed start keeps the
question, with Try again.

**A page that fails to load says so, instead of blanking the app.** The heavier
pages are fetched when you open them, and a tab left open since before a release
asks for a file that is gone. That took down everything, the way out included.
Now it reloads itself once, and if that doesn't help, the rest of Newt stays up
around a Reload button.

**Notifications can be cleared.** Clear all, or an × on each. Friend requests
stay, since they are waiting for an answer. Notices from the instance also show
their text again: the server had stopped sending it, so they read "Newt" and
nothing else.

**The three stories under the lead have Save and Discuss on a phone.** They were
hidden to save width; they sit under the headline now.

**Home, pressed at home, goes to the top.** The Today tab, the sidebar row and
the wordmark all do it.

**The front page is a sample edition you can try.** Signed out, Newt opens on
what an account is like: pick topics and the edition and the feed below it change
as you do. Creating an account happens in a dialog in place, and the topics and
anything you tried to save come with you. The "What is Newt?" box that opened
over a first visit is gone. The page is rendered on the server as well, so a
search result or a shared link has today's headlines in it, and with no theme
chosen Newt follows your system instead of opening dark.

**On the reading list, swiping left is Read later.** It took the article off the
list, which is a lot to happen to a flick that means "not now". It leaves this
batch and leads the next one. The card has Read later and Share as icons.

**On a phone, the article reader covers the tab bar**, and a comment's menu opens
in whichever direction there is room for it.

### Upgrading a self-hosted instance

No migrations and no new settings. Browsers hold on to favicons: if a tab still
shows the green newt, reload it once with the cache bypassed.

## v2.7.0 - Explore is a page for following things, and Settings is a form with a preview

**2026-12-21**

**Explore opens on what to follow, not on a search box.** It used to be a
search field over the whole suggested directory - 150 tiles under 19 category
chips that wrapped onto three rows. It is the board's front page now: starter
packs, suggestions from what you already read, the directory, and beside them
what is being followed this week and who is writing here. The chips are one row
that scrolls, and **Add by URL** sits by the title for the site that is not in
any directory.

**Starter packs follow a shelf in one press.** Five of them - indie tech blogs,
AI research without the hype, slower world news, weekend long reads, a little
design every day - each a few directory sites with **Follow all** (or "Follow
the other 3" when you have some). Packs name directory entries rather than
addresses (`lib/exploreHome.ts`), and a test fails if one stops resolving, so a
pack can never follow something the directory does not vouch for. They land
unfiled, not in a folder per pack.

**"Suggested for you" says why.** The shelves you follow most supply the sites,
and the line under the heading names what put you there: "Because you follow
The Verge and Daring Fireball". It is worked out on the page from the directory
and your subscriptions (`utils/exploreSuggest.ts`) - no recommendation service,
just a reason you can check. Someone who follows nothing in the directory gets
the head of each shelf instead.

**Every card says how busy the site is.** "About 25 a day", "3 a week" - posts
by publication date over the last two weeks, from rows this instance already
stores. A site nobody here follows has no count, and the card says nothing
rather than guess. Counting by arrival would have made every newly followed
site look like it posted forty times a day, since following backfills its feed.

**Popular this week is directory sites only, from two new followers up.** A
subscription's URL is whatever was followed, and a friend's personal feed
carries its token in the address, so ranking arbitrary URLs would publish
them. And on a small instance "1 new follower" is not a trend, it is a person:
the floor is the same one Explore's search already uses before a feed counts
as shared. Personas and banned accounts are not counted.

**Writers on Newt are the people `/recent` already lists.** Two public posts,
two-factor sign-in, no upheld report lately - and nobody else. Because that set
is public already, the Writers tab can match a name anywhere in it, where the
friends search has to stay prefix-only. Each row says how much they write and
about what, with a one-press Follow.

**A site you follow through another of its feeds counts as followed.** The
directory matched on the feed address alone, and publishers have several:
Ars Technica's entry is feeds.arstechnica.com, while following "arstechnica.com"
by hand resolves to arstechnica.com/feed. So Explore offered Ars Technica to
people already reading it, and a starter pack's Follow all would have added it
twice. A subscription on a directory site's host now counts as following it -
on Explore, in the first-run picker and the manager's Discover tab, and in this
week's counts (one person per site, however many of its feeds they hold) - but
only where the host names one directory entry, since BBC News and BBC Sport
share bbc.co.uk (`utils/directoryFollow.ts`, mirrored in `lib/suggestedFeeds.ts`).

**The search box has three tabs inside it: Sites, Writers, Articles.** Sites
searches the directory by name, address and description; Writers, the people
above; Articles is the search Explore always had, in its three tiers. The tab
rides in `?in=`, except for Articles, so every `/explore?q=` link made before
still means what it said.

**Settings is three columns, drawn the board's way.** A serif title, a quiet
list of the sections down the left (in a new order: Account, Appearance,
Reading, Search, AI, Advanced), the section as ruled blocks on the page's own
ground - no tinted card inside a card for every switch - and a preview beside
the two sections that have something to preview. On a phone the list is a row
that scrolls. The switches are the board's: ember when on.

**Account saves once.** It used to save four ways: names and email waited for
Save profile, while the photo, the cover and every link went to the server the
moment they were touched - so a cover you were trying on was already on your
profile. Everything on the screen edits one draft now, the preview beside it
shows the draft, and a bar at the foot says "You have unsaved changes" with
Discard and Save changes (`utils/profileDraft.ts`). Leaving the page with
changes asks first. The cover is a row of round swatches, links reorder by
dragging (or by the arrow keys on the handle), and the preview card is your
profile as other people see it.

**Appearance gains an accent, a text size and Reduce motion.** Theme is three
cards, each drawn in its own theme's colors. The accent is Fern, Ember or Mono;
it replaces the three accent properties on the root, and every wash and tint
derived from them follows (`tokens.css`). Today's view is the four cards of
v2.5.0's views, then Density and Text size (S, M, L - a multiplier on Today's
type, `--today-text`, so the views keep their proportions). Reduce motion adds
to the system's setting rather than replacing it: transitions finish at once,
and the scripted smooth scrolls check it too (`utils/appearance.ts`). A small
Today beside it is drawn in the chosen theme, accent, view, density and size.
These apply before the first paint from a local copy, the way the theme does.

**Quick clicks in Settings no longer undo each other.** Two settings writes in
flight together each wrote the other's key back as it was, because the server
merges a write into what it read a moment before: picking Ember and then Paper
quickly kept one and dropped the other. Writes are queued now, and the page
shows a change before the round trip instead of a third of a second after it.

## v2.6.0 - Ask reads like a conversation, and the comment box only grows when you need it

**2026-12-20**

**Ask is three columns ruled off from one another.** Chats on the left, the
conversation in the middle, the sources it read on the right, running edge to
edge under the top bar rather than as panels inset in the page's gutter. The
chats column groups by Scheduled, Today, This week and Earlier, one line per
title, with a clock on a schedule and the tier icon on a shared thread. The
sources rail is a ruled, numbered list in the serif, each row savable, and it
steps aside below 1240px, where three columns left the conversation a column of
three-word lines; each answer's "Read N articles" chip is the index there.

**A blank Ask is a question and a box.** "What are you looking into?" in the
serif, centred, with the composer under it and two starters - Catch up and
Reading list - in a row below. The composer is one box now: the field on top,
and along its foot the scope chip, the paperclip, Quick / Deep and a round send
that turns into Stop while an answer arrives. In a conversation the follow-ups
are one strip that scrolls sideways instead of a stack that ate a third of a
phone screen. The header carries the title, share, and an outlined Make a post.

**The phone gets the board's two screens.** The home is "Ask", the two starters,
the morning brief as a card, and recent chats as a ruled list you tap into, with
a one-row composer (paperclip, field, send) parked above the tab bar - which
now stays on Ask's home rather than standing down for the whole page and leaving
the hamburger as the only way off it. A conversation stands the bar down, puts
the scope chip at the head of the follow-ups, and raises the chats from the
header's list button.

**The slash menu narrows as you type and walks with the keyboard.** It listed
all five commands whatever was typed and could only be used with the mouse;
"/sa" now offers /saved alone, the arrows move through it and Enter or Tab takes
the highlighted row (`utils/askSlash.ts`). It opens below the composer on the
blank page and above it in a conversation.

**Quick / Deep and the scope chip did nothing, and now they do.** The reply was
built in a callback that closed over the first render's choices and never saw
another, so every answer went out Quick over all feeds whatever the toggle and
the chip said. They are dependencies of the callback now, and the request
carries what the composer shows.

**/schedule schedules the question you ask, at seven on your clock.** It used to
schedule the composer's contents the moment you picked it - but the menu only
shows while the composer holds a bare command, so what it scheduled was the
text "/sche". Picking it now arms the composer (a chip says "Every morning at
7:00 AM", and its × disarms it), and the next question you send is kept as the
daily ask. And the times were UTC throughout: the server stores and runs a
schedule at a UTC "HH:MM", and the page showed that string and sent the time
input's value back as though it were local, so "every day at 07:00" was eleven
at night in California. The page speaks local time now and converts at the edge
(`utils/scheduleTime.ts`); a schedule made before this shows its real local
time, which for most people is not the morning they meant.

**A failed answer no longer locks the composer.** The stream sends no `done`
after an `error`, so the in-flight state stayed up: the composer showed Stop and
refused every follow-up until somebody thought to press it. A failed turn keeps
its words and its error and offers **Try again**, which answers the waiting
question without storing it twice; a thread reopened with a question and no
answer says so, with **Answer it**. The latest answer gets **Ask again** beside
Copy.

**One comment composer, and it grows only when you need it.** It was a tinted
box around a second, bordered box at a fixed 220px, which is a lot of paper to
put in front of "agreed". It is one card now - who it answers along the top, the
writing, and a hairline over one band of tools and posting controls - starting
at two lines and growing with what you write. The resting state is your face
beside a one-line "Add a comment". The six everyday tools stay along the foot;
**Aa** opens the rest on a row of its own above them (headings, the three
lists, a table, underline, strikethrough, emoji, and Markdown at the far end),
where it used to run on in the same row and push Reply onto a line by itself.
The footer reads the board's way: the Ctrl + Enter hint, the visibility chip,
Cancel as words, and an ember Reply. The visibility menu says each tier plainly
- Public, "Anyone can read it"; Friends, "Only your friends"; Personal note,
"Only you" - in sentence case, in Settings too.

**On a phone a reply docks at the foot of the screen.** Above the keyboard, the
screen's full width, with a × to close it and a round send; the comment it
answers scrolls up to sit just above it, and the thread keeps a "Replying below"
note where the reply will land. A reply nested three deep used to be a column a
few words wide that the keyboard covered. Quote and code step out of the phone's
row of tools; Aa still opens everything.

## v2.5.0 - Today has four views, a welcome, and nothing that changes shape behind your back

**2026-12-20**

**Four views, the same four everywhere.** Today's switcher had grown to six
icons - the phone board's Cards, Headlines, Mosaic and Timeline beside the
desktop board's Reader and Paper - stored in one setting and quietly redrawn as
one another depending on the width of the window: Reader became a timeline on a
phone, Paper became Cards, and a "Reading style" sheet beside them changed the
density, the pictures and the grouping on top. It is four now - Mosaic, Reader,
Headlines and Paper - on every screen, picked from a labeled switch under the
greeting (icons alone on a phone). It stays out of the shell's top bar on
purpose: the bar is the same chrome on every page, and a switch for Today's
views has no business over a profile or a post. A preference saved by an older version
lands on its nearest survivor: Cards and the old magazine become Mosaic, List
and Timeline become Headlines (`utils/feedStyle.ts`, tested).

**Mosaic sizes cards by interest.** Cards of different sizes, packed into two
to four columns by width. A story from a favorite site or matching a favorite
tag gets a wide card - two columns, three when it is both - spaced out so a
favorites-only page is still a mixture rather than a stack of slabs; the rest
show their picture or their lead by what they carry. The sizing is
`utils/mosaicLayout.ts`, tested; the packing is a grid of 4px rows each card
is measured into, which is how a card can both span columns and sit in a
masonry.

**Reader is email-style.** The list on the left - source, age, headline, an
ember edge on the one you are reading - and the story on the right: its tags,
the headline, Open original, Save and Discuss, and the full text when Newt has
it. J and K walk the list, E marks the story read and moves on, S saves, O
opens the original; the keys stand down while Newt's reader is open over the
page, and Enter on a focused button is that button's. The story the view
opens on (the first unread) holds once picked, rather than jumping to the
next unread the moment Discuss or E marks it read. On a phone a row opens
Newt's reader instead.

**Headlines is a table, Paper a front page.** Headlines is one table - unread
dot, source, headline, topic, length, age, comment and save - with a Compact
density switch; on a phone it is rows you swipe right to save. Paper is "The
newt evening edition": a lead with art and two stories under it, a Latest
column, numbered Quick reads, a comic in the corner when your feeds tag one,
and everything else below the fold so nothing loaded is out of reach
(`utils/edition.ts`). In every view the headline is an ordinary link to the
publisher and the comment glyph opens Newt's reader.

**Today opens on a welcome.** The date, a greeting, your favorite sites (with
their unread counts) and tags as chips, one story to lead and three to follow,
and the reading list's rail beside them, starting level with the lead. The
chips filter the whole page, not just the welcome. The lead prefers a favorite
with a picture (`utils/todayHighlights.ts`); the three under it prefer unread
stories but fill from read ones when the unread run short, so a mostly-read
page still has a welcome rather than a lone card. The picks hold for the life
of the page: picking prefers unread stories and scrolling past the welcome
marks them read, so an earlier draft swapped the highlights out mid-scroll and
dropped the old lead into the view below. The view never repeats a pick.

**Every view loads a bigger page.** The page-size setting was scaled for the
list only; now Headlines and Paper take three times it and Mosaic and Reader
twice, because the welcome takes four stories off the top and a page of ten
filled half a Mosaic.

**One toolbar instead of the filter bar.** All, Unread and Favorites, then
Mark all read. The folder, site and topic menus went with the bar: the
favorites are the chips, a folder's sites are in the rail, and a site's page
is one press away. Unread now survives switching Favorites on or off rather
than quietly resetting. Mark all read was marking the whole feed while
Favorites was on - the server took the scope and the client never sent it -
and under a favorite tag it now marks what the filter shows, since a tag is
sifted in the browser and the server has no scope that says it.

**The account menu moved to the foot of the sidebar.** Press your name at
the bottom left and Profile, Settings, Admin and Sign out open upward from it;
the avatar menu in the top right is gone. Two menus of the same rows, one in
each corner, was one too many, and the sidebar's foot already carried your
face and name. On a phone the sidebar lives behind the hamburger, so the menu
and the way out go with it.

**Show images and Dim read articles moved to Settings → Appearance** with the
sheet gone; "group by source" went with it. The old cards, timeline and day
dividers left Today, and so did their utilities (`feedDay`, `feedCluster`,
`feedSort`), the style sheet, the separate masthead and two components nothing
had drawn for a while (`FavoritesBand`, `FavoritesControl`). The Reader pane's
one HTML sink - server-sanitized article content, the same the reader shows -
moved from `FeedPanel.tsx` to `TodayViews.tsx`, and `check-security`'s
allowlist moved with it. `measure-filter-bar.mjs` now measures the bar where it
still lives, on the search page.

## v2.4.0 - The reading list asks how long you have, and keeps its word

**2026-12-20**

**The queue is a sitting, not a search.** Pick 5, 15 or 30 minutes and the
page packs a queue to it - that much it did before. What it did not do was
hold still: every article you finished let the window refill behind you, so
"your 15 minute queue" never ended. Now the pick freezes the sitting. The line
over the card counts up ("1 of 4 done", with a bar), the tally on the right
turns into what is left, and when the last one lands the page says so -
"That's your 15 minutes", what you read, how long it took, how many remain -
with one ember press for another round and the way back to Today. The sitting
lives in memory: a reload starts a fresh one, which is what a sitting is.
The arithmetic is in `utils/readingSession.ts`, tested; removed articles leave
the count rather than inflating it, and an article that left the pile from
another tab is treated as removed, never as read.

**The card is the way in.** Read now is gone from the up-next card; tapping
the card - or any row's title, or Enter - opens the article at the publisher,
in a new tab, which is where reading happens. The two presses underneath are
Done and Comment (with the thread's count on it), and Comment is the door to
Newt's own reader: the conversation is the one thing the publisher's page
cannot offer. The footnote says the rest: tap to read, swipe left to remove. The flick was wired backwards - a rightward swipe bared
a label reading Remove on the far side - and both labels showed at once. Now
a swipe right bares Done on the left in fern, a swipe left bares Remove on the
right in the danger wash, each only for its own direction, and the card tips
as it slides, the way the board draws it. Under the card the rest of the
sitting is a numbered list on a wide screen - the rail beside it starting
level with the card rather than with the chips - running total down the side,
done rows struck through in place with Undo · Comment · Write a post - and
plain rows on the phone, which already has the card for a number.

**Comment opens Newt's own reader, never a frame.** Articles from the list
used to open in an iframe reader that first asked the server whether the
publisher allowed framing, and most do not - so what you got was a popup the
browser may well have blocked, and a page that otherwise went nowhere. Comment
now opens the reader the feed uses, wearing the board's chrome for the pile: "← Reading
list · 2 of 4" in the bar, the source and age over the title, the lead with a
single wide Keep reading that is an ordinary link to a new tab, and a dock at
the foot - Add a comment, Write a post, Ask when a model is connected, and
Done in ember. Done takes you back to the list and the next card. Add a
comment opens the composer with a switch beside it, "Mark as done when I
send", on by default, because a comment is usually the last thing one does
with an article.

**The iframe reader is gone altogether.** The Library tab on your profile was
the last place still opening articles through it; its rows open the same
reader now, carrying their own headline, source, image and lead so a saved
link the archive never stored still opens on the article rather than on its
domain. The component went with its last caller, and so did the server's
`check-frame` endpoint - one fewer place that fetched a reader-supplied URL,
even behind the SSRF gate.

**Done means read, and counts.** The two chips above the question are the
page's two faces now. Done shows what you finished - by today, yesterday,
earlier, each row with its time, its comment count and the way back - with
the week's grid at the top. The number on that chip no longer includes the
articles Pond cleanup swept away: those go to the Archived shelf unread, and
the sheet says in so many words that they do not count. Marking done is its
own request on the server (`POST /reading-list/:id/done`), which moves the
row, stamps it opened, and marks every feed copy of the article read - which
is what the profile's reading activity counts, and the one thing that makes
the card's "counts toward the reading activity on your profile" true rather
than hopeful.

**A Done says so, briefly, with something to do about it.** The toast is the
board's inverted pill - dark on the light theme, light on the dark - with
Undo at its end and Comment and Write a post underneath. It floats over the
phone's tab bar now instead of under it: the page column is a stacking context
of its own, so the toast, the reader and the cleanup sheet are all hoisted to
the document the way the shell's other overlays already were.

**Pond cleanup names its press.** "Look over them" became "Remove 66", which
is what the press leads to; the sheet it opens is the board's - three named
articles with Keep beside each (Kept, in fern, once pressed), See all, one
wide ember Remove and a quiet Not now - and it sits on the bottom edge of a
phone with its corners rounded only at the top. The shelf picker and the
add-by-URL field that had crept in beside the tallies are gone; neither was
in the design, and shelves have a home on the Library already.

## v2.3.1 - Explore points at the pages you already have

**2026-12-16**

**A directory tile opens the site's own page.** v2.3.0 shipped the click with a
preview dialog of Explore's own; the dialog is gone, and the tile goes where
every other hostname in the app goes - `/s/<domain>`. A site page is a place you
can come back to, open in a tab and send to somebody, which beats a preview that
ends when it closes, and bylines in search results now lead there too. The
preview endpoint went with the dialog rather than lingering as unused surface.

**The site page earned the trip.** It used to answer an unfollowed site with an
empty shelf and a follow button, because everything on it was scoped to what
your account already held. A site in the suggested directory now shows its
newest stories even before you follow - read from the same shared rows the
signed-out front page already serves to strangers, never fetched on demand, so
the page anyone can reach stays a page that cannot make the server pull. The
directory's blurb and paywall label ride along under the header, and one story
published through two of a publisher's feeds (the BBC keeps news and sport under
one host) is dealt once.

## v2.3.0 - Settings found its shape, Explore learned to preview, and Ask became your context

**2026-12-16**

**Settings stopped hiding things behind "New tab".** The pill that held both
appearance and search is two pills now - Search, holding nothing but what the
search box does, and Appearance, one click from dark mode instead of two - and
Reading gave up two settings nobody was steering by: articles-per-page (the feed
paginates at ten with Load more, and a value you once chose is still honoured)
and the reader overlay (nearly every site worth saving answers X-Frame-Options,
so it opened in a new tab anyway, after an animation pretending otherwise).

**Explore tiles open before you follow.** Every directory site is clickable now:
it opens a preview of the site's newest stories - real headlines and leads, not
a blurb - and the Follow decision lives at the bottom of the sample. The
endpoint behind it only answers for suggested-directory addresses and only from
rows already in the database, so it can never become a "go fetch this URL for
me" door. Followed sites are no longer hidden from the directory either; they're
in it, tagged Following, which is where the "PC Gamer isn't even there" reports
were coming from.

**The directory got shelves.** Five new ones - Books, Film & TV, Music, Food,
Travel - plus AI, which earned its name rather than living scattered through
Tech, and additions everywhere the shelves were thin: Kotaku, Krebs, Schneier,
Vox, The Hill, Mother Jones, Marginal Revolution, Noahpinion, Import AI,
Interconnects, The Gradient, Microsoft Research and more. Forty-odd candidates
failed the sweep and went into the do-not-re-add ledger with their reasons, per
the file's own rule: every entry on the list was fetched and confirmed before
it went on.

**Ask became your context.** A question about recency itself - "what happened
today", "catch me up" - has no keywords for the archive search to match, so the
planner now recognises them and hands the model your newest articles instead:
newest first, a three-day window that widens to a fortnight rather than answer
empty, narrowed by a subject word when the question carries one ("what happened
in AI today"). Your reading list rides along with every grounded answer as
suggestions - plainly labelled as saved, never as read - because half of what an
ask is for is "and what should I actually read?". The old index calls itself
Previous asks, and the starters include the questions this finally makes
answerable.

**Citations became things you can act on.** The cards under an answer keep what
the model saw - each cited article's lead, stored with the message - so "What it
saw" expands inline on a thread opened months later without a single request.
Each card offers Save (through the shell's one save pipeline, dialog and shelves
included) and "Ask about this" (attaches the piece like /reference and drafts
the question around it, without spending the turn on words you didn't choose).
Draft ideas deliberately kept their feed-only provenance: their anti-hallucinated-URL
join only works while every candidate URL came from one place.

## v2.2.1 - The pager is gone, and the dock learned to sit still

**2026-12-08**

**The phone's magazine pager is gone.** v2.2.0 gave the pager's cards a
scrollable region of words, so that a fixed snap unit would stop clipping them.
The unit was still fixed, and the clipping still found ways through - card
headers and text cut off, reported a third time from a phone. A container with
a height it must not exceed and content it must fit has no honest answer, so
the container is gone: magazine on a phone is the magazine grid again, one
column of natural-height cards, the same clamps as every other screen, and
nothing on a card ever cut.

**The dock learned to sit still.** It was three buttons spread to the screen's
edges over a surface that read as nothing at all. It is an island now: inset
from the edges, rounded corners, the shell bar's own translucent paper and
blur - the bar's twin at the other end of the screen - and its buttons wear the
bar's icon-button paper exactly, the row centred. The pile's count sits on a
badge at the corner of its button, the way the bell's does.

**The reading list is never in two places at once.** The dock used to stay up
while the reading list room was open, so the room and the button that opens it
were on screen together. The dock - and the scroll-to-top that floats with it -
now gets out of the room's way while the room is up.

## v2.2.0 - The phone got a dock, and the pager stopped cutting headlines

**2026-12-08**

**The phone got a dock.** The controls that lived a scroll away from the thumb -
the reading list above the feed, the filters stuck under the shell bar, the newt
button floating in a corner - moved to a bottom dock, in the shape an iOS app's
is. The newt button and the … that holds the whole filter bar are always there;
the reading list animates into the dock once its launcher in the page has
scrolled away, and opens the room from anywhere. On a phone the cards scroll
inside the pager's own port and the window barely moves at all, which is what
made scrolling back up to any of those controls feel stuck; the dock ends the
argument by putting them where the thumb already is. The filter bar and the
dock's sheet are one control in two places, never two controls: one state, one
set of filters.

**The pager stopped cutting headlines.** A card whose words need more room than
its screen gives used to have its headline clipped through the middle of a
letter - the snap unit is a fixed height, and the card's overflow was doing the
clipping. The card's words are a region that gives way now: they scroll their
own text instead, and the artwork, the byline and the buttons stay exactly
where they were.

## v2.1.0 - The views stop looking alike, and the footer stops scrolling into you

**2026-12-08**

**The footer is off the app's pages, and what it said moved to Settings →
Advanced.** On a phone it sat below the feed, and scrolling the page background -
not a card - brought it into view with nothing to read above it, taking space it
had no business taking. Who made Newt, who hosts it, and what version you are
running are in Settings now, where they can be looked up rather than scrolled
into. The marketing pages and the sign-in screens kept theirs; a footer on a
page you arrived to read is a colophon, and a footer below a river you are
swimming in is an obstacle.

**Cards got thinner and magazine got thicker, and the two stopped looking
alike.** The cards view used to pad short headlines out with the article's
lead, which left it and the magazine view one font size apart. Cards are for
scanning headlines and the buttons under them now - title, byline, actions,
nothing else. Magazine keeps the words, and spends more of them on the sites
you favorite: when a favorite's piece has more in it than the snippet showed,
the magazine shows more of it, re-extracted from the article's own stored text
under the same rules the feed always cut snippets by. The extra words are
fetched only for the favorites that need them, so a page without any costs
nothing.

**The reading list's magazine view is the feed's magazine view now.** Same
grid - 250px columns, dense packing, two-wide features - and the same snippets
on the cards. Saved articles carry their lead now: it is captured at save
time, in the longest form the card had, and a favorite's longer excerpt comes
along with it. Articles saved before this release get theirs from the article
archive on the next server start (or by hand, `scripts/backfillReadingListSnippets.ts`);
an article added by URL has no feed text to capture and stays title-only,
which is what it always showed.

**Magazine on a phone became a pager.** One card to a screen, one swipe per
card, the edges of the neighbours peeking past - the shape of reading a
magazine rather than a river. Deliberately the feed only: search, site pages
and the reading list are finite lists that end, and that is where scrolling is
honest.

**The list view stopped misplacing its columns.** The hero artwork was taking
the headline's column and shifting every column after it one to the right. A
row is data, not a picture, and the art is gone from the list.

**Typing on a phone stopped stalling.** Keyboard-inset publishes settle before
the editor repaints, and the editor and the river are memoized, so a notes
autosave no longer re-renders a screenful of cards in the middle of a word.

**The version check now reads the tag, not just the tree.** The bump commit
and the working tree always agreed; what drifted was the tag, cut on a commit
that predates the release it names - v2.0.0's tag points at a tree that still
said 1.28.1. `check-versions` verifies a tag's own package files now, so a tag
on the wrong commit fails CI instead of shipping. Alongside it: the wired app
is smoked against a real Postgres in CI, the typing budgets are pinned, and
the mechanical security-model invariants run on every PR.

## v2.0.0 - Newt is a visual RSS reader: you follow sites, not keep bookmarks

**2026-12-07**

**The unit of Newt is now a site you follow.** Until now Newt was a bookmark
dashboard with a feed attached: a tile in the sidebar might have had a feed
behind it or might not, and the feed lived in its own list, under its own
"categories", reached through a second set of folders. Two ways of keeping one
site was the confusion at the center of the app. In v2 the sidebar *is* your
subscriptions. Clicking a site opens the website, clicking a folder opens it in
place, and editing (favorite, rename, tint, move, unfollow) is behind each
row's **···**, so a folder's name no longer gets cut off by three buttons. The
UI says "folder" everywhere it used to say "category".

**A site has to have an RSS or Atom feed.** Follow a site, OPML import, the
first-run picker and re-pointing a site's feed all resolve the address to a
real feed first, and refuse with a reason ("No RSS or Atom feed found at
example.com") when there isn't one. Before, the batch routes only checked that
the string parsed, so an OPML file could fill a sidebar with rows that would
never produce an article. Re-pointing a site now also goes past the admin
blocklist, which it used to skip. A GitHub profile resolves to that person's
public activity feed, which the profile page doesn't advertise.

**Bookmarks with no feed are removed.** A reader has nothing to show for a link
with no feed, and keeping a second system alive for them was the thing v2 sets
out to stop. Your own instance converts them with a one-off script (see
Upgrading below). Every bookmark with a feed becomes a site in a folder of the
same name, a pinned one becomes a favorite, and a color you picked is kept.
Everyone whose bookmarks changed gets one notification in the bell listing what
became a site and what was removed, since this server has no email to send it
by. Bookmarks that only work on your own network (a NAS, a router, `localhost`)
count as having no feed: the server can never fetch them, so they could never
be sites. Importing a browser's bookmark file is gone too. **OPML import and
export** replaces it, which is how you bring a reading list from another reader
and take it with you again.

**Favorites get more of the page.** Star a site and it moves into the tile grid
at the top of the sidebar. Today opens with **New from your favorites**, their
latest as large cards, and in the river their articles take more room and carry
a gold byline. Favorite sites and favorite tags now share one **★ Favorites**
group in the filter bar: sites first, which narrow the feed to that site, then
tags, which narrow it to matching articles.

**The AI feature is called Ask now, and Explore is for finding things.** Ask
lives at `/ask`, the name people already typed into the search bar, and old
`/explore/<id>` links redirect to the thread. `/explore` searches the whole
instance in three tiers: articles from sites, posts by people you follow, then
everyone else's posts. Not every feed anyone added is searched, only your own,
the suggested directory, and feeds at least two accounts follow. Feed rows are
shared, and a private feed with a subscriber's token in its address, or a feed
added to push junk at everybody, is nearly always one account. Posts keep their
visibility and blocks in every tier, and drafts never appear, not even your own.

**Signed out, the front page is a feed.** A visitor sees what Newt is before
being asked to sign up: the newest from the suggested directory, at most four
stories per site so one prolific publisher can't fill it, with every card
control working (Save and Follow ask for an account). An admin picks which
directory sites lead it under Admin → System → Front page, and with none picked
it uses the whole directory, so a new instance isn't empty. Choosing sites
after signing up is step two of the same flow, with any site the visitor tried
to follow already ticked. The landing page moved to `/about`, and **What is
Newt?** opens it as a dialog, by itself once per browser.

**An admin can see whether any of this works.** Admin → Overview → Analytics
shows page views and visitors, top pages and referrers, the sites readers were
sent to, click-through by surface and layout, follows and favorites, and the
signup funnel. It is first-party and stores nothing that identifies anyone. A
page is recorded as its route (`/u/:user`, never the name), a search as its tab
and result count, never the words. A visitor is a hash under a salt that is
deleted after one day, and no cookie is set. Do Not Track and Global Privacy
Control are honored, raw events go after 90 days, and `ANALYTICS=false` turns it
off.

**Feed article links can no longer carry a script.** An item whose link is a
`javascript:` or `data:` address is dropped when its feed is read. The CSP
already stopped one from running, but v2 shows articles to people who never
chose the feed (Explore, the front page), so the check now lives where the
data comes in rather than only at the last line of defense. The release
security review also put a daily cap on how many analytics events one network
can add, and bounded the front page's server-side cache.

**Headlines from feeds that pad their CDATA read cleanly.** The Economist writes
every title as a CDATA section with line breaks around it, and the parser only
unwrapped one that filled the tag exactly, so its headlines arrived starting
with a literal `<![CDATA[`. Titles are rewritten the next time a feed is read,
so the ones already stored fix themselves.

**The server runs on Node 26**, the current LTS. Node 20 reached end of life in
April. CI now builds both images, applies every migration to an empty database
and audits dependencies on every pull request.

### Upgrading a self-hosted instance

1. **Pull the new images and restart.** The server applies its migrations by
   itself at start (`prisma migrate deploy`). v2.0 adds columns and tables and
   drops nothing, so your bookmarks are still there afterwards, just no longer
   shown.
2. **Convert the bookmarks, dry run first.** It prints, per account, what will
   become a site, what will be removed and why, and what couldn't be reached.
   It writes nothing.

   ```bash
   docker compose exec server node dist/scripts/migrateBookmarksToSites.js --dry-run
   ```

   Then run it for real without `--dry-run`. Anything whose site didn't answer
   is left alone, so run it again later to retry those. `--user <name>` limits
   it to one account. Outside Docker it's
   `npm run migrate-bookmarks --workspace=server -- --dry-run`.
3. **Before upgrading to v2.0.1, run it once more with `--final`.** That run
   also removes the bookmarks that never answered. v2.0.1 drops the bookmark
   tables, and they can't be dropped in v2.0, because migrations run at start,
   before you could run the script. Sites behind bot protection (Stack Overflow,
   npm, Etsy and eBay among them) refuse the fetcher and end up in this group.
4. **New variable:** `ANALYTICS` (default on). Set it to `false` to record
   nothing. Both compose files pass it through. The nightly rollup runs with the
   feed scheduler, so `FEED_SCHEDULER=false` stops that too.
5. **Moved:** the AI feature is at `/ask`, and `/explore/<id>` redirects there.
   The landing page is at `/about`, and `/features/bookmarks` redirects to the
   Sites page.
6. **Admin:** with no sites picked under Admin → System → Front page, the
   signed-out front page shows the whole suggested directory.

## v1.28.1 - Eighteen security advisories closed, nothing you will see

**2026-12-04**

**Every advisory `npm audit` reported is fixed: 3 critical, 8 high and 7
moderate, down to none.** This is the same database Dependabot reads, so its
alerts clear with it. Nothing in the interface changes. Most of the fixes were
patch releases deep in the dependency tree, in the libraries that parse request
bodies and query strings, spawn processes, quote shell arguments and speak
WebSocket, and they came in without changing anything above them.

**The server's copy of Vite was pinned to a vulnerable release.** It had been
fixed to exactly 8.1.3 at some point, so it never moved to a patched one. The
server never imports Vite, so the vulnerable code was installed but never ran,
but a pin with no reason behind it is how a fix gets left behind. Both
workspaces now take `^8.4.1`.

**Two of the fixes needed more than a bump.** The test runner was quietly
installing a second, older Vite (7.3.6) through the React plugin, which needed
a major upgrade of the plugin (4 → 5) to drop it. And Prisma 7.10.1 pins a
version of `effect` with a known advisory, so the root `package.json` now
overrides it to a patched release. The alternative was going back to Prisma 6,
which would have traded a fixed advisory for a downgrade of the database
layer. `@prisma/client` and `@prisma/adapter-pg` now match the 7.10.1 CLI,
which they had drifted from.

**happy-dom moved to 21,** its only patched release. It is the browser stand-in
the client's tests run in and never ships to anyone.

## v1.28.0 - The reading list stops asking you to save what you already saved

**2026-09-23**

**The pill on a reading list card archives now, instead of saying "Save".**
Every article on that screen is one you saved - that is what put it there - so a
button offering to save it was answering a question the card had stopped asking.
The one left is whether you are done with the thing, and the pill is that answer
now: press the label and the article goes onto the Archived shelf, keeping its
row and its save count, exactly as clearing it always did. The caret still holds
everywhere else it could go - Unsorted, any shelf you have made, a new one by
name - for the times the answer is "keep this" rather than "done with this", and
Unsave is still the last row, still the only thing here that deletes.

**The × in the card's corner went with it.** It archived too, which meant one
card carried two controls with one outcome, and the smaller of them only
appeared on hover. On an art-less card the corner it floated in was 46px of
padding the headline now gets back, and in list layout it was a 26px column the
byline now gets back.

**A card that is already on the Archived shelf turns the pill around.** Browsing
Archived, the label reads Unarchive and puts the article back on the pile, which
is the one useful thing it can do there - before, it was a button offering to
file an article onto a shelf it was already on.

**Opening the reading list re-reads it.** A new tab sits open for hours while
the same account reads, files and archives from a phone, a second window, or the
Library tab on its own profile; the list was fetched once, when the tab was
opened, and showed that until the page was reloaded. Opening the room is the one
moment we know it is about to be looked at, so that is where the request goes -
the articles and the shelves both, since an article archived somewhere else made
the Archived shelf there, and a rail that knows about the articles but not the
folder has nowhere to show them.

## v1.27.2 - A + on every folder, and a rail that scrolls

**2026-09-08**

**Filing a link starts on the folder you want it in.** Every folder row in the
rail now carries a + beside its ···, and pressing it opens the add-bookmark
dialog already filed into that folder. It was two steps before - open the
dialog from the foot of the rail, then find the folder again in its dropdown -
and the folder you meant was usually the one under the pointer at the time. The
button keeps the ··· menu's manners: invisible until the row is hovered, so a
resting column of folders is still a column of names, and always visible on
touch, where there is no hover to reveal it.

**The folder list scrolls when the rail is a dropdown.** On a narrow window the
rail moves into the hamburger, and there the wheel did nothing at all anywhere
over the folders - a list of thirty folders showed the first few and there was
no way to reach the rest. The rail is built so the folder tree scrolls inside
itself, which needs the box holding it to have a height for the tree to overflow
against; the dropdown was handing it none, so the tree became a scroll container
with nothing to scroll and quietly swallowed every wheel event meant for the
dropdown around it. The phone's navigation sheet had the same fault for the same
reason. Both now behave the way the sticky rail on a wide window always has:
Places stays put at the top and the folder tree scrolls under it.

## v1.27.1 - The search box searches here first

**2026-09-05**

**A plain query opens a search page instead of leaving for Google.** The box has
always searched some of what is here - bookmarks, notes, the reading list, and
since v1.20.0 the whole feed archive - but only as a dropdown of eight rows, and
only as a way of getting back to one thing you half-remembered. Press Enter and
you left for a search engine.

That dropdown could never answer the other question: what is on this instance
about a subject. Two of the corpora it has to reach were not searchable by text
at all. A post was findable through its author's profile or a tag hub and
nowhere else; an explore only from the article it was started from, which is no
help at all when the thing you remember is what you asked rather than what you
were reading at the time.

So /search is a page now. Six corpora at once - feed articles, posts, explores,
your saved articles, your bookmarks and your notes - each in its own section
with a count, and a tab per corpus for when you know which one you want. Both
the query and the tab are in the address, so a result set is a thing you can
send to somebody or come back to.

**A result is a feed card, because that is what it is.** The same article, found
a different way - so the page is built out of what the feed already has rather
than out of anything of its own. The control bar is the feed's control bar,
frosted and stuck under the shell bar exactly as it is over the river, with the
groups this page has an answer for: which kind of thing to show, which site,
which topic, and the layout switch at the far end. The cards are the feed's
cards, at the feed's measurements - list is the same 26px table with the same
four columns, cards is the same 200px column, magazine is the same 250px grid
with features spanning two tracks - and the column is the same width, because
the feed does not clamp its own either. And the two buttons on them are the
feed's two buttons: Save files an article to the reading list or a shelf, and
Discuss opens the reader, with Explore, Repost and Share behind its caret. A
search page that invented its own filters, its own card and its own way to save
would have made you learn the app twice.

Two things moved to make that true rather than merely look true. The bar's
surface and its stickiness were written in FeedPanel, which meant a bar anywhere
else was a second copy of them; they belong to the control bar and are now in
it. And the Save menu's list of destinations was in FeedPanel too, with a note
saying it was shared "so the two can't drift apart about what Save means" - it
is in utils now, where a third surface can reach it without copying it.

**Results page, rather than stopping at twenty.** Twenty was the server's page
size and nothing ever asked for a twenty-first, so a search that matched two
hundred articles looked exactly like one that matched twenty. Narrowing to one
kind of result now scrolls: the same sentinel-and-button the feed uses, loading
the next page as you reach the foot of the list, with the button underneath as
the manual way and as the thing that says there is more.

Two details worth stating. The counts read "20+" rather than "20" wherever there
is another page, because twenty is how many were fetched and not how many exist
- the server could only turn that into a real number by re-running the match
with the visibility rules applied to every row rather than to one page of them,
which is a whole second query to decorate a heading with. And every ordering
that paging reads gained a final tiebreaker on the row's own id: without a total
order, two articles published in the same second can swap places between one
page and the next, which shows one of them twice and loses the other. Paging
stops at 400 rows deep, where the honest answer is a narrower query rather than
a slower page.

**Cards carry their artwork, in the feed as well.** Cards was the text view: the
picture only appeared in magazine, because the code asked which layout you were
in rather than whether the article had a cover. That threw away the one thing
that tells two headlines apart at a glance, in the densest view there is. Both
grids draw the cover now, at the same 16:9 bleed. The two magazine variants that
opt out still do, for reasons of their own - a text card is the variant *for* the
articles with no art, and a brief runs its whole snippet where a banner would
push the piece below the fold.

The source under a headline is a link to that publisher's page here, the same
journey every byline in the app already offers - so "what else has this site
run, and what have I kept from it" is one click from a result rather than a
search of its own.

**The web is one keystroke away rather than gone.** /g, /d, /b and /br still go
straight out, and the dropdown offers both: searching here, then searching the
web, in that order. A typed address is still an address - a hostname goes to the
hostname, not to a page of results about it.

**Posts and explores got full-text indexes.** Both are stored generated tsvector
columns, weighted the way the feed archive's is: a post is title, then excerpt,
then its tags; an explore is its title, then the title of the article it came
from. A post's *body* is deliberately not in there - it is sanitized HTML, and
indexing it would make every embed attribute and tag name a searchable word. An
explore's transcript is not in there either, for a stronger reason: those
messages quote your own private comments and reading-list notes back at you, so
indexing them would make a shared thread matchable on words its author never
wrote and does not know are in it.

**What you can see is decided in one place.** The ranking query is deliberately
blind - it ranks every matching row on the instance - and the visibility filter
is the tiers-and-blocks rule the rest of the app already runs on, applied
afterwards. One consequence worth stating: your own drafts and your own private
explores are in your results, badged as what they are. Everyone else's are
public-or-friends as always.

**Share links say what they point at.** The link Share put on the clipboard was
the article's whole URL in base64 - 318 characters for a local news story, of
which the only readable part was the domain of *this* site. It is now
`newt.page/s/www.cascadiadaily.com/2026/sep/05/facing-rising-rent-fairhaven-taphouse`:
122 characters, and a link somebody can look at and decide whether to open.

It needs no shortener and no database of redirects, because the path *is* the
article - `https://` plus the host and the path, read straight back. It sits
under the publisher's page rather than taking a prefix of its own, which is the
relationship the two pages actually have: `/s/cascadiadaily.com` is everything
gathered from them, and one segment further down is a piece of it.

Two smaller things fall out of the format. The tracking tail is dropped, which
is where most of that 318 characters was - a syndication URL is often more utm
than article, and none of it means anything to the page it points at. And the
handful of URLs the short form cannot carry back exactly - an http-only
publisher, an article whose own URL has a query, a bare front page - still get
the old base64 link rather than a guess. Every link already shared keeps working
and always will: those are in other people's chats, and stored as the href of
every reference embed written before today.

## v1.27.0 - The list becomes a list, and finishing with an article stops deleting it

**2026-08-31**

**List view is a table now.** It was the card layout laid on its side: every
article still carried its own rounded, bordered, shadowed surface with 16px of
padding and a 12px gap to the next one, so a row cost about 62px and a 1080px
screen held eleven articles. The point of a list is to see a lot at once, and it
was losing to the Cards view on exactly that.

The surface is gone. One hairline between rows and nothing else - no border, no
radius, no shadow, no lift on hover, no gap - and a row is about 31px, which is
twenty-six articles in the same screen instead of eleven. Title, source, the two
pills and the date are real columns that line up down the page, because each row
is a grid with the same explicit tracks rather than a flex row that sizes to its
own contents. Unread stops being a tinted card and becomes a 3px accent bar in
the gutter, which is legible at this height where a wash is not.

Both list views changed - the feed's and the Library's - because they are the
same control strip on the same kind of object, and only doing one would have
left a saved article looking nothing like the feed article it came from. On a
phone the table folds to two rows an article rather than three: the headline
takes a line with the date, and the byline and the controls share the line under
it.

**The list asks for three times as many articles a page.** The per-page setting
(Settings → 5, 10, 20 or 50) was picked looking at cards, and a list row is less
than half the height of one - so ten articles went from filling the screen to
covering about a third of it, and you were left staring at empty space until the
infinite scroll had fired three times. In list view the setting is scaled rather
than overridden, so it still means what it says relative to itself: 5 is still
the smallest bite and 50 still the largest. Cards and magazine are unchanged.

**Clearing an article off the reading list archives it instead of deleting it.**
The Save pill learned to show how many people have saved an article in v1.26.0,
and that made the old behaviour wrong: the count is `COUNT(DISTINCT "userId")`
over the reading list, so pressing the ✕ on something you had finished reading
quietly took a number down that other people can see. Having finished with an
article is not the same as never having kept it.

So the article moves onto a shelf called **Archived** - an ordinary Library shelf
in every respect but one, which is that it cannot be deleted. Deleting a shelf
tips its articles into Unsorted, and allowing that here would empty the whole
archive back into the Library in a single press. You can still rename it,
recolour it, browse it, and move anything back off it onto another shelf
whenever you like. It is made the first time you archive something rather than
handed to every account up front.

**Un-saving moved into the Save menu.** It used to be reachable only by pressing
a pill that already read "Saved", which meant the reading list - where every card
is a saved article but the pill still says "Save", because pressing it files onto
a shelf - had no way to offer it at all. Now that clearing a card archives rather
than deletes, taking a save back needs somewhere of its own: it is the last row
of the caret's menu, under a rule, in the colour destructive things are
everywhere else. That one really does delete, and the article's save count comes
down with it - which is the whole difference between the two actions.
## v1.26.0 - An article says how many people kept it

**2026-08-31**

**Every Save pill now carries a number: how many people have saved that
article.** It sits on the pill itself, in the feed, in the Library and in the
reader, next to the comment count that has always said how much was *said* about
a piece. Saving is the quieter signal of the two — most people who keep an
article never write a word about it — and until now it left no mark at all,
which meant a piece forty people had put away looked exactly like one nobody had
touched.

**It counts people, not saves.** Filing the same article onto two Library
shelves is allowed and is a real thing to want, so counting rows would have let
one reader run the number up alone; the count is `COUNT(DISTINCT "userId")`. It
counts by canonical key too, so the copy saved from the bookmarklet and the copy
saved from the river with a `?utm_source=` on the end are one article — the same
key that decides which comment thread those two share.

**It is an aggregate and it stays one.** A Library is self-only — the absence of
a visibility column on `ReadingFolder` is what guarantees that — and the endpoint
answers with a number per URL and nothing else: no names, no shelves, no dates.
Your own save is inside the number rather than excluded from it, because a count
that doesn't move when you press Save reads as broken.

**The number moves when you do.** Save and it goes up, unsave and it comes back
down, without waiting for a round-trip — and filing an article you had already
saved onto a second shelf leaves it alone, since that is the same person twice.

The counts for a whole screenful come back in one request
(`POST /api/v1/reading-list/counts`), the same way comment counts do, and the
badge holds its width with tabular figures so a card doesn't twitch when a 9
becomes a 10.

**The card's two narrowing steps moved up to make room for it.** The badge is
about 25px the action strip did not have to find before, and the old thresholds
had roughly 4px of slack — measured on a saved article showing "Saved 128" next
to "128 in the discussion", the strip overflowed its card between 340px and
360px, which is the band just above where the noun in "128 in the discussion"
used to come back. The noun now goes at 380px and the strip becomes one column
at 275px (425px and 315px for touch), so nothing overflows at any card width.

## v1.25.0 - The feed's controls become one bar, and it comes with you

**2026-08-20**

Every control the feed has was arranged in two bands above the articles: the
buttons that act on it in one row, the filters in a bordered box under it. Both
of them scrolled off the top of the screen the moment you started reading, which
is the moment they start being wanted. You notice that one category is flooding
the list, or that you have read everything worth reading, some way down the
page — and the only route back to any of it was scrolling all the way up.

**It is one bar now, and it sticks under the shell bar for as long as the feed
is on screen.** Unread and Filters at one end, then Mark all read, Manage feeds
and the layout switch at the other. Cards pass underneath it through the same
frosted glass the shell bar and the bookmarks rail already wear, so the strip
reads as chrome rather than as a card that refuses to scroll.

**The two bands were not an accident, and the reason they existed still holds.**
"Mark all read" writes to every article you have and cannot be undone; a filter
chip only changes what you are looking at. Dressing them identically and sitting
them side by side was the fault that split them apart in v1.11.0. That is now
settled *within* the row instead of by leaving it: the actions sit behind a rule
at the far end and wear a solid fill against the chips' outlines.

**One line, at every width, and never two.** The bar is `flex-wrap: nowrap`, and
it sheds in a fixed order as it narrows rather than stacking: the active-filter
pills give up width first and ellipsise, then the three filter chips fold into
one Filters menu, then the actions fold into a single **⋯** menu, and finally
the Filters chip drops its word for its funnel. At 320px that leaves Unread, a
funnel and a ⋯ — three controls on one line with room to spare.

**Nothing has to become an unlabelled glyph any more.** The old row answered
pressure by dropping words: Manage feeds went icon-only below 620px, and the end
of that road was "Mark all read" as a bare double-tick that clears every article
you have. The ⋯ menu has room for sentences, so both keep their labels at every
width — and the icon-only rule is deleted rather than merely unused.

**The thresholds are the bar's own width, measured, not the window's.** The feed
sits in a column beside a 248px rail, so bar width is not even monotonic in
window width: a 900px window gives the bar 868px because the rail has just
dropped away, and a 901px window gives it 563px because the rail is back. Every
viewport threshold is wrong on one side of that jump, and the old one was
wrong on exactly the side where three chips and three labelled buttons stopped
fitting. A `ResizeObserver` asks the row instead (`useElementWidth`).

`scripts/measure-filter-bar.mjs` sweeps the bar across eighteen widths and fails
on either a wrap or an overflow — an overflowing row is the worse of the two,
since a document wider than the viewport is what makes mobile Safari scale the
whole page out. Run it with `--filtered` to sweep with two pills showing, which
is the case that used to force the second line.

**Favorites stopped being a chip and folded into Topic.** It was never a fourth
axis — it selects topics, by star instead of by name — and it filters on exactly
the list you star from, so the filter and the thing it filters on now live in one
panel: Favorites at the head, then every topic in the feed with its star beside
it. The two compose rather than replace each other, so "Favorites" and one topic
at once is still sayable, and the chip says so: **Topic: Favorites · AMD**.

**Nothing the old chip could do was lost in the fold.** Its text field is now
the Topic list's search box, which offers to favourite whatever you typed when
the feed has never published it — so a tag can still be favourited before it
first turns up. And favourites the feed has *stopped* carrying are listed under
"Favorites not in this feed" at the foot of the same panel, with a star and
nothing else: a favourite that has quietly stopped matching has to stay
switch-off-able from the page it is affecting, and filtering to a topic with no
articles under it was never worth offering.

That search box appears on short lists now, since a starrable group needs it
whatever its length. It no longer takes focus on a touch device — autofocusing
it threw a keyboard over the list you opened the menu to read.

**The reading list's folders joined its filters in the same single bar.** Its
shelves were a rail of their own above the filter row, which put three strips of
chrome between the title and the first card — most of a phone screen before an
article appeared. The shelves are a group in the filter bar now, alongside Topic
and Site: **Shelf: To read**, with the pile at the head of the list and every
folder under it carrying its own colour and count, exactly as the rail showed
them. Add, Manage folders and the layout switch moved to the far end of that
same row, behind the rule, and fold into the **⋯** with their words intact.

**A shelf is not a filter, and the bar knows the difference.** Picking a folder
does not narrow the pile, it swaps the pile — so the shelf stays out of the
filter count, out of the read-out, and out of "Clear all filters", which now
means *show me everything on this shelf* rather than *walk me off it*. Its chip
says where you are at all times and carries no ✕, because there is no such thing
as no shelf; you leave one by picking another.

That also deleted the rail's own measuring apparatus, which laid out a hidden
copy of every shelf chip to work out how many fit. The bar already answers that
question once, for everything in the row, off its own width.

**The site filter offers every site you follow, not just the ones on screen.**
It was built from the articles the page happened to be holding, so a publisher
only became filterable once it had already dealt you a card. Narrowing to one
that had been quiet for a page or two meant scrolling the river until one of its
articles turned up — and by then you had found the thing you wanted the filter
for. The list now comes from your subscriptions, so a site is filterable because
you follow it, which is the only thing that should ever have decided it.

Picking one narrows the query rather than the response: `&feed=<id>` alongside
the category's `&folder=`, composing with it. That also puts the numbers right,
because they are counted against the same scope — the Unread chip counts that
site's unread, "Load more · N remaining" counts what is actually left of it, and
"Mark all read" clears that site rather than everything you have. Each row
carries its host beside the name, and the search box matches either: "ABC News"
and `abc.com` are the same row, and which one you reach for is up to you.

**Long URLs stop stretching their cards off the page.** A headline or a snippet
containing a bare link had nowhere to break, and a grid item is never narrower
than its own longest word — so one article posted with its URL as its title
pushed its column past its track and the grid past the window. Measured at a
430px viewport, the document came out 603px wide, which is what makes mobile
Safari scale the whole page out. The words may break now (`overflow-wrap:
anywhere`) and the boxes may be narrower than their words (`min-width: 0`);
both halves are needed, since a break nothing asks for never happens.

**Artwork that fails to load no longer moves the page under you.** Hero images
are lazy, so on a slow connection one can fail seconds after its card was laid
out — long after the reader has scrolled past it. Hiding it then takes ~170px
out of a card above the viewport and slides everything below it up by that much,
which reads as the feed skipping content. Chrome, Firefox and current Safari
absorb this with scroll anchoring; measured on this feed, the card being read
moves 0px where the engine anchors and 166px where it doesn't. iOS versions
predating WebKit's support are still a large share of real phones, so the scroll
offset is now put back by hand — but only where the engine won't do it itself,
since compensating on top of the browser's own correction would double the jump
instead of cancelling it. The reading list's thumbnails go the same way.

**Half the magazine cards were 0px wide between 601px and 620px.** Two rules
disagreed about where the grid stops having two columns: the grid went to a
single column at 620px, and the wide feature card stopped spanning two columns
at 600px. In the twenty pixels between them a card asked for two columns of a
one-column grid, which makes an implicit second track with nothing in it to
size against — so the track resolved to 0px and every card the dense packer
put there resolved to 0px with it. Measured at a 610px window: tracks of
`562px 0px`, card widths alternating 562, 0, 562, 0, and 112px of the document
hanging off the right-hand edge. Both rules now read 620px, and the comment on
each says it has to match the other.

Several other suspects were measured and cleared, so they don't get looked at
again: appending a page moves no card already on screen (0px at phone widths,
3px at desktop), marking a card read doesn't change its height, and the magazine
variants are stable under appends by construction.

**Sticky, not fixed.** `position: fixed` inside `.bodyGrid` is clamped to the
grid's box rather than the viewport — the grid's finished entrance animation
leaves a transform behind, which makes it the containing block for everything
fixed inside it. Sticky is also what this actually wants: the bar belongs to the
feed and should leave with it rather than ride over the reading list above.

### Posts becomes a console, and the console becomes one file

v1.24.0 gave Admin and Settings the same shape — a card with a sticky nav, a row
of section pills and a small wordmark saying which screen you were on. Posts
never got the memo. It was a bare 760px column, a width nothing else in the app
used, under a 26px heading and a line of counts, with New post floating beside
them. Three screens you go to in order to manage something, three designs.

**Posts is the third console.** Same card, same sticky nav, same wordmark
eyebrow, and it lines up with the bookmarks rail like the other two. Explore is
deliberately left alone: it is a stack of two cards on the rail's own glass, and
the offset between them is what makes clicking off a conversation a way back.

**The counts became the filter.** "2 published · 1 draft" was a sentence that
told you there was a draft in the list and then left you to find it. It is now
three pills — All, Published, Drafts — with the counts inside them, drafts in
amber like the row spine they match. Client-side over a list already loaded, and
not in the URL: Settings' and Admin's sections are addresses because they are
places you send somebody; which of your own posts you are squinting at is not.

**New post moved into the nav.** The nav is the part that stays, so the button
is as reachable at the bottom of forty posts as at the top — which is the thing
a floating action button usually gets bolted on to achieve.

**The chrome is one file now.** Seventeen classes were duplicated byte-for-byte
across `SettingsPage.module.css` and `AdminPage.module.css`, which is two places
for one design to drift — and it had. Admin's wordmark is an `<h1>`, the app
ships no global reset, and its `margin: 0` had gone missing, so the browser's
default `0.67em` margins made the admin nav row **16px taller** than the
identical nav in Settings. Both now compose from
`client/src/styles/pageConsole.module.css`, measured identical on every chrome
dimension. The one thing the three screens don't share is width, and that is now
a `--console-max` variable each sets for itself: 1100px for Admin's tables,
980px for Settings' rows and for Posts.

## v1.24.0 - The consoles lose their sidebars, and feeds stop being punished for size

**2026-08-19**

The admin console had nine navigation rows in a rail of its own, sitting beside
the navigation rail the rest of the app already has. Two columns of navigation
side by side argue about which one is the navigation, and nine flat rows gave a
report queue and a list of stat cards exactly the same weight. It is now **four
sections** — Overview, Moderation, System, AI — in a row across the top, with a
sub-nav underneath where a section holds more than one view.

**Four is the number that matters.** It is the most that fits a narrow window
without scrolling, which is the one thing the old rail could not offer at any
width. That also retires the console's second screen: below 720px it used to
become a drill-down — a list of tabs, then one tab with a back button — because
a 180px rail and a table of users could not share a phone. Two rows of pills
can, so there is one nav at every width now.

**The grouping is by the job, not by the table.** Moderation holds Reports,
Users, Comments and Posts, which were four unrelated nav rows and are in fact one
workflow: you arrive from a report and act on a person, a comment or a post.
System holds Feeds, Errors and the Audit log — Feeds and Errors adjacent on
purpose, since the Errors table filters by a `feed` source and the Feeds tab
keeps its own refresh log, so feed failures were already being rendered twice
under two different nav rows with nothing to say they were the same events.

**Every section pill carries a glyph** — a grid for Overview, a flag for
Moderation, a cog for System, and Settings' own star for AI. Four words of much
the same length and weight are harder to aim at than four shapes, and this is
the row somebody crosses on the way to a table they use every day.

**Sections are a grouping, not an address.** `/admin/users` is still
`/admin/users`, and `/admin/reports/<id>` is still the way a report alert in the
notification bell reaches one report. Which section a view belongs to is derived
rather than written into the URL, so no existing link, bookmark or notification
broke.

**Overview answers "what needs me?" before "how big is the database?"** Open
reports, failing feeds and errors in the last 24 hours now sit above the stat
grid as a strip of ways *in*, rendered only when they are non-zero. Thirteen
equally-weighted stat cards made "3 open reports" read exactly like "1,204
bookmarks", when one is work waiting and the other is trivia.

**And the console finally has a container.** The nav was a card and the content
was bare, so the screen read as a floating sidebar with nothing attached to it.

**It also says what it is now.** `Admin`, with a shield, in the left of the nav
row — the pills name the section, the section names the job, and nothing named
the console, so `/admin` read as another page of the app that happened to have a
Users table on it. It rides in the row the pills were already leaving half empty
rather than costing a strip of its own, and the browser tab reads
`Reports · Admin · Newt`. Overview and AI have no sub-nav, and their pills used
to sit directly on the nav's bottom border — a row with a rule ruled against it,
which reads as a button that has grown a base. They have their own padding now.

### Settings is the same console

Two long-form configuration screens had arrived at two different answers — a
232px rail with seven rows in Settings, a nine-row rail in Admin — so the two
places you go to change how the app behaves had nothing in common but a
scrollbar. Settings is now the same one-container, pills-across-the-top console,
with the same wordmark, the same sliding lozenge and the same sub-nav.

**Seven rail rows became five groups.** *New tab* holds Appearance and Search,
which were two rows for one screen: the theme, the background and the bookmarks
*are* the new tab, and so is the field in the middle of it. *Advanced* took
Integrations whole — between them they held four blocks, and "advanced" versus
"integrations" is not a distinction anybody was navigating by. Account, Reading
and AI are one section each.

**Groups are a grouping, not an address.** `/settings/appearance` is still
`/settings/appearance`, and `/settings/reading#comments-sort` still lands on the
switch it names. `/settings/integrations` resolves to Advanced rather than
falling back to the index, because its settings did not go away — they moved,
and their anchors came with them.

**One nav at every width.** Below 720px Settings used to become a drill-down —
the section list, then one section with a back button — because a rail and a
column of setting blocks could not share a phone. A row of pills can, so the
second screen, the chevrons and the back button are gone, and the row scrolls
sideways with the lit pill kept in view.

**The settings search is gone.** It was a field and a hand-maintained index of
every switch with the words somebody might type looking for it — a second way to
find things, kept in step by hand, for a screen that is now five groups deep. The
*anchors* it used to produce are still here and still work:
`/settings/reading#comments-sort` lands on the switch it names, flash and all.
Nothing in the page emits one any more; a pasted or bookmarked one does.

**Both consoles line up with the bookmarks rail again.** The shell lays the rail
and the page column out as two grid siblings that begin on the same line, and
both consoles carried 8px of top padding — an eighth of an inch of two panels of
one app being out of true.

### Feed history, in three tiers

Feed articles used to be deleted seven days after they left a publisher's feed —
and search read that same table, so the searchable corpus ended there too. So did
Explore's grounding, which has been asking for a **365-day** window since it was
written, against a table that could never hold more than a fortnight of anything.

The obvious fix — raise the TTL — is the wrong one, and it is worth saying why.
Three of the river's queries have no date bound at all: `fetchStories` sorts every
item in every feed you follow before applying its `LIMIT`, `countStories` counts
the same set with a correlated `NOT EXISTS` per row, and `countNewStories` groups
it and *cannot* be pruned by an index, because `MIN()` per group has to see every
row of the group — and that one polls on a timer. They are quick today only
because the river is small, and it is small for a reason that has nothing to do
with time: ingestion is capped at 50 items per feed per refresh, so the river is
bounded by how many feeds you follow and stays flat forever. Raising the TTL
would have bought search depth by making the front page slower every month.

So there are three tiers now:

- **Recent** — the river, unchanged. Still "as long as the publisher lists it,
  plus seven days' grace", which adapts to publishing cadence for free; a fixed
  window would have emptied the river for anyone following a monthly newsletter.
- **Archive** — a new table, keyed on the canonical article key, written on
  ingest, held for about three years. Only search and Explore read it.
- **Pinned** — anything you commented on, cited in a post, or saved to your
  reading list never expires at all.

**Search got faster as well as deeper.** The archive is one row per article, so
the `DISTINCT ON` both search paths needed is gone — the dedupe happens at write
time now. That removes a full sort of every matching row from a query whose
`LIMIT` is applied last and so could never cut it short.

**Article bodies are kept.** They stay out of the search index for the reason
they always did — boilerplate and "subscribe to our newsletter" footers make
terrible search terms — but Explore quotes article text to the model, and
grounding over a three-year archive with nothing but snippets would have been a
poor trade.

Searches stay scoped to your own subscriptions: the archive is deduped across the
whole instance, so a join table records which feeds carried what.

**Two one-off scripts after upgrading**, neither urgent and neither able to lose
anything if skipped:

- `npx ts-node scripts/seedArchiveFromFeedItems.ts` copies the articles already
  in the river into the archive. Without it the archive still fills itself, but
  only from the moment of deploy — whatever is in the river at that point is a
  fortnight of history that would expire unrecorded. Run it once, soon after
  deploying. Safe to re-run: it widens the sighting window and fills blank
  columns, and will not overwrite a better copy written by live ingest.
- `npx ts-node scripts/backfillArticleKeys.ts` gives reading-list rows written
  before this release their canonical key, so "saved to my reading list" starts
  pinning articles against expiry. The retention sweep reads a missing key as
  "keep", so waiting only ever retains more than necessary.

### Feeds were being dropped for being ordinary

`MAX_FEED_BYTES` was 2 MB, justified in its own comment as "a few hundred KB at
the high end" for a 50-item full-content feed. That estimate was wrong by an
order of magnitude and it was quietly killing perfectly good feeds: **PCGamer's
is 2.65 MB and 99% Invisible's is 3.45 MB.** Neither is exotic. 99PI had reached
the 20-failure threshold and been switched off altogether for being large.

The ceiling is now **10 MB**. The limit counts *decompressed* bytes, which is
why gzip was no rescue — both feeds are under 400 KB on the wire — so this bounds
heap rather than bandwidth, and at five concurrent fetches the worst case is
about 50 MB of transient buffer.

An oversize feed also **says so** now. node-fetch's own words for it are
`content size at <url> over limit: 10000000`, which reads to an operator as a
fault in Newt rather than as a feed bigger than we agreed to download.

Feeds already disabled by this need re-enabling once from **Admin → System →
Feeds**; nothing was deleted.

### Making a heading no longer loses the caret

Asking the editor for a heading on a **blank line** — `/h2` and Enter, or typing
`## ` — took the caret with it. The line stopped looking selected and the
formatting bar went blank, because the selection had been left pointing at the
paragraph that had just been swapped out for the heading. On an empty line there
is no text for the caret to be *in*, so it sits on the block itself, and that is
the one boundary a block swap cannot carry across unaltered. It now follows the
block onto its replacement. The same fix covers quotes and code blocks, which
lost the caret the same way.

### Explore cards take a click anywhere

A conversation in the Explore index opened only if you hit its title, which is
often one short line with obviously-clickable dead space either side of it.
**The whole card opens the conversation** now; Share and Delete still take their
own clicks. The card is one control, so it keeps a single focus ring and a
single stop in the tab order.

**Delete says "Delete".** It was a bare `×` sitting a few pixels from Share —
a glyph you have to already know the meaning of, on the button that throws a
conversation away. It stays quiet beside the outlined Share pill rather than
being promoted by the label, and on touch screens it is now visible at all
rather than waiting for a hover that never comes.

### Ideas: the composer's answer to the blank page

Proofread reads a draft once it exists. **Ideas** is for before that. Next to
it in the composer's footer is a button that opens a box, you say a couple of
sentences about the piece you have in mind, and you get back **angles to take,
questions the piece would have to answer, and articles from your own feeds
worth reading first**.

**It will not write the post.** No outline of finished sentences, no
introduction, no paragraph you could paste — and there is no Insert button,
because the moment a composer hands you prose the post stops being yours. That
is the same line Proofread holds by reporting instead of rewriting.

**It reads what you have already gathered.** The brief is only the start of it:
whatever is in the draft goes too, and so do the **first three links in it** —
followed, read, and handed to the model as text. A reference card cites its
source on `data-url` rather than in its `href`, so cards count as links; a
pasted URL is read through the same SSRF gate and the same page cache Explore
uses, so a link nobody has ever fetched costs one request and a link two drafts
share costs none. The panel says how many it managed to read, because "it had
your three sources" and "all three were behind a paywall" are very different
reasons for a thin answer.

**And it searches your archive.** The same planner Explore uses turns the brief
into search terms and runs them over your subscriptions, which is the one source
here that knows what happened last month. Titles, publications and dates come
from your own archive rather than from the reply — a URL the model invents has
no row to join to and is dropped rather than reaching you as a plausible link to
a piece that does not exist.

**Then a second opinion on every article before you see it.** A keyword search
over a year of your reading turns up coincidences — a piece about a different
story that happens to share a name — and the model that wrote the angles is not
a good judge of them: the reading list is the last field of its own output,
which is exactly where a model is most willing to be agreeable. So a separate,
cheap pass reads the brief and the articles and answers one question about each:
does this give *this* piece something. Keeping none is a real answer and is
often the right one; an article you open, read and find has nothing to do with
your post costs you more than the missing one would have.

The button appears once a model is connected and **does not wait for you to have
written something**, which is the case it was built for. It runs on your own
model, on a ceiling low enough that writing the post outright is not an option
it has.

### Personas can point at a door instead of talking

A persona could comment on an article, reply to somebody, or draft a post. All
three are a character with an opinion, which is the part of a generated account
that stays uncomfortable however honestly it is labelled — the badge says what it
is, and it still reads as somebody's take.

**There is a fourth verb now: Angles.** A persona reads the article and posts a
short card of two to four places a reader could take it next — an open question
the piece raises and does not settle, something in it that is easy to misread, a
consequence it does not draw itself. Each entry ends in an **Explore this** link
that opens Explore with the question already asked and the article already
attached.

**Nothing about it is trying to pass as a person.** It gives no verdict on the
piece and it is not written to sound like a comment: a list of questions with
links on the end is a thing only software would post, and reads as one. That is
a sturdier disclosure than an instruction not to claim to be human, which is a
layer the badge had been carrying on its own.

**The persona's dials do more work here, not less.** A skeptical persona asks
what the evidence was, an analytical one asks how the mechanism actually works,
an enthusiast follows the interesting detail. Voice, formality and interests
decide which door gets pointed at, rather than how an opinion gets phrased.

**Comment, reply and draft a post all still exist.** Angles is an addition, and
the menu says what each verb does before it does it: Angles and Comment both post
publicly and straight away, while a post is still a draft that goes nowhere until
somebody opens and publishes it.

**Worth knowing before the first one is posted.** Explore runs on the reader's
own model key while personas run on the instance's, so a reader who has not
connected a model in Settings follows one of those links and is asked to connect
one. The question is still there to read either way.

### A post links back to the rest of them

A post page had no route from the piece you are reading to the body of work it
belongs to. The only thing pointing at the author was their avatar, which goes
to a profile — the right destination for "who wrote this", the wrong one for
"what else have they written". There is now a **Posts** button in the top bar:
your own goes to the manage list where the drafts are, anybody else's to the
Posts tab of their profile, which is the public list of the same thing.

The bar is **two groups** now rather than one flat row. Ways out of the post sit
on the left and things you can do to it on the right; as five equal children
spread by `space-between`, Report ended up exactly as far from the edge as
Follow and nothing distinguished a navigation control from an action.

### The profile's overflow menu stopped being cut in half

**Copy link** and **Copy RSS** live behind the ⋯ beside the button at the top of
a profile, and on a phone the menu opened straight off the side of the card.
Two things were wrong and both are fixed. The card clipped its own contents —
`overflow: hidden`, there to keep the cover image inside the rounded corners,
which also cropped anything opening downwards out of the last row; the cover
now rounds and clips itself and the card stays open. And on a narrow screen the
action row stretches to the full width, which left the ⋯ wherever the buttons
before it happened to end while its menu stayed anchored to its right edge — so
the menu unfolded leftwards past the edge of the card. The ⋯ is pushed to the
far right there, and the menu opens back into the card at every width.

### Editing a bookmark stopped resetting its colour

Opening **Edit link** on a bookmark whose colour you had picked by hand, fixing
a typo in the name, and saving would put the colour back to the one derived from
the domain. The dialog opened with the colour picker on "auto" for every
bookmark regardless — while the preview beside it showed the stored colour, so
nothing looked wrong until the save had already happened, and the only way out
was to re-pick the colour every time you edited anything else.

The dialog now works out which of the two states it is in when it opens, and the
preview shows the colour that will actually be stored. A colour that matches
what the domain derives is still treated as auto, so it keeps following the
domain if you retype the URL.

## v1.23.0 - Models move into the panel, and start reporting for duty

**2026-08-17**

v1.22.0 configured the personas' model through two environment variables, which
meant a shell session to change a model name. Endpoints now live in **Admin →
Personas → Models**: add several, mark one default, let a persona override it,
and see what all of them have been doing.

**One setting deliberately did not move, and it is the important one.** Which
*private* hosts the server may reach stays in `OPERATOR_LLM_PRIVATE_HOSTS` in
the environment. The split is the whole security design: changing which model
answers is a preference and belongs in a UI, while letting the server open
connections inside your network is a capability. Editing a table row needs an
admin web session — a borrowed laptop, a stolen cookie. Editing the environment
needs the host. Since the site model is the only call in Newt permitted to reach
a private address, that capability stays on the expensive side of the line while
the day-to-day settings move to the cheap one.

So the panel may name any endpoint. A public one works. A private one works only
if its host was named on the host machine, once. The form says so **while you
type** — it recognises a private address, checks it against the allowlist it was
sent, and explains the refusal before the request is made; the server re-checks
on save and returns the same explanation.

**`trusted` now grants far less than it did, which is why it is safe to reach
from a UI.** It no longer means "skip the check for this one URL". It means
"consult the operator's allowlist", and with an empty allowlist it changes
nothing whatsoever — so a route that set it by mistake gains exactly nothing. An
approved host is also still connected to over a **pinned** agent now, at the
address just validated; the old exemption skipped pinning entirely.

**Multiple endpoints, because the schema cost is nothing and the hardware cost
is not.** A second box, or a hosted fallback beside a local GPU, is free. Two
*models on one GPU* is not: only one is resident at a time, so alternating makes
Ollama unload and reload. The persona form warns when a choice creates that
pairing, and the Usage panel names it when the numbers show it — a p95 more than
four times the median on one endpoint is almost always swapping.

**Usage monitoring answers the question a self-hosted operator actually has**,
which is not "what did this cost" — a local GPU bills nothing — but "is the box
coping". Every generation is logged, successes and failures alike, with tokens,
wall-clock duration and the error text. A failure-only log could not tell a
healthy endpoint from one nothing has called since the last deploy; that is the
reasoning `FeedFetchLog` was built on, and this follows it at 30 days rather
than 7, since generations are tens per day rather than one per feed per poll.

Three things the statistics refuse to do, each with a test:
- **Latency percentiles exclude failures.** A refused connection returns in 2ms
  and a timeout in 30s; neither describes the model, and both wreck a p95.
- **Zero tokens means "not reported", not "free".** Ollama only sends usage on
  newer builds, so rates are computed over calls that reported some — counting
  the rest as zero would misrepresent the hardware.
- **An average over no samples is null, not zero.** A median of 0ms would read
  as an instantaneous model.

A deleted endpoint keeps its history: `SiteModelUsage` is `SET NULL` with the
label and model name denormalised, so the rows stay readable. Same for a deleted
persona, which is the case where the log matters most.

Migration `20260817160000_site_models`. `lib/llm/operator.ts` is gone, replaced
by `lib/llm/siteModels.ts`.

## v1.22.0 - The instance can speak

**2026-08-17**

An admin can now create AI personas: accounts the instance runs, with a voice
you set, that comment on articles, reply to people, and draft posts. Everything
they write carries an **AI** badge.

**The model behind them is the operator's, not a user's.** Every AI feature
until now ran on a key the reader connected themselves — no instance key, no
fallback, an account without one simply had the features hidden. That rule is
unchanged for research, proofread and Explore. Personas are the exception,
because there is nobody to charge: a persona has no account holder. So there is
a second, separate credential read from the environment (`OPERATOR_LLM_BASE_URL`,
`OPERATOR_LLM_MODEL`), reachable only by admin-only routes, and used for nothing
else. Unset, personas cannot generate and the panel says which variable is
missing; nothing else changes.

**That credential is the only endpoint Newt will call at a private address**, and
it is the reason an Ollama container can serve this without ever being published.
The private-address rule exists because a base URL *typed by a user* is a request
to fetch an arbitrary address on that user's behalf, and sign-ups are open — none
of which describes a value read from the process environment. The exemption is
not granted by a flag: `resolveTarget` re-derives the address from the
environment and honours the flag only on an exact match, so a route carrying a
user's URL that set it by mistake still gets the ordinary check. An unset
variable trusts nothing, which needed stating in code — `undefined === undefined`
would otherwise have made an unconfigured instance trust everything. There are
tests for each of those.

**A persona is a `User` row, not a new kind of author.** It gets a profile, a
blog, threading — and, the part that decided it, **blocking and reporting**. A
reader who wants nothing to do with a persona has exactly the tools they have
against anybody else. A separate authorless content type would have meant
reimplementing all of that and would have left readers with no way to mute one.
`Persona` holds the tone dials; the `User` row is the identity, and deleting one
deletes both, along with everything it wrote.

**Disclosure does not depend on the model cooperating.** The prompt does tell a
persona never to claim to be human, and that is a second layer, not the layer.
The badge renders from `User.isPersona`, which is denormalised onto the user row
and carried on *every* public shape of a user — `PUBLIC_USER_SELECT`,
`AUTHOR_SELECT`, comment nodes including replies and tombstones. Selected there
rather than fetched where a badge happens to be drawn, because the moment it is
opt-in per surface, some surface added later forgets it, and the failure mode of
forgetting is an undisclosed AI account.

**Three verbs, and two of them are not the same size of action.** A comment and a
reply post publicly and immediately — one paragraph in a thread whose context
makes it obviously a reaction. A post is created as a **draft**: it is a
standalone page with a title, a URL, an RSS entry in subscribers' folders and a
search footprint, and publishing that unread is a different kind of mistake. The
menus say which is about to happen, and the result line names the outcome rather
than saying "done".

A persona can only reply to a **public** comment. It is nobody's friend, so
answering a friends-only one would put both the reply and the fact of the
original in front of an audience its author chose to exclude. Article context is
also read as the persona rather than as the admin, so a persona cannot react to a
comment it has no business seeing — the same rule the research routes already
follow.

Every persona action lands in the audit log, `persona.generate` included. It is
the one routine entry in that table, and it is the one that answers "who told it
to say that". Deleting a persona is marked destructive alongside `user.delete`,
because it has the same reach.

`Persona.guidance` is admin-authored text that goes into a system prompt, so it
is capped, and the safety rules are appended *after* it. That ordering is a soft
defence and it is the only one — which is why the field is admin-only.

Also: `PersonaBadge` is its own module. It started inside the admin panel, which
meant the public blog post page imported the whole Personas form to render one
span.

Migration `20260817120000_personas`, added by hand as usual.

## v1.21.1 - The card said "Comments" while you wrote about it

**2026-08-17**

1.20.2 made the number on a card count the whole discussion — replies plus the
posts and shared explores about the piece — and renamed it accordingly. The
reference cards in the composer kept half of that.

The row shows "4 in the discussion" once the live count arrives. Until it does,
it rested on a hardcoded "Comments" — so a card named the same thing two ways,
and named it wrongly first. That first version is the one you actually look at
while writing, because the count lands a moment later, and article and post
embeds always show the row whether or not anyone has said anything.

The resting label is now "Discussion". One rule, in `RichEditor.module.css`,
which is where the row's text lives: a count cannot be baked into stored markup
that will outlive it, so the label before it arrives is CSS rather than content.
Published posts pick it up from the same rule — the embed styles are `:global`
and `PostBody` has no copy of its own.

## v1.21.0 - The newt button becomes a menu

**2026-08-17**

Two pills sprang out sideways from the round "n" in the corner. That works for
two things and stops working at four, which is what the browser extension needs
it to hold: Notes, New note, Share and Save.

So the pills are now one panel, stacked vertically above the button. Not four
floating pills in a column - one surface with hairlines between the rows,
because four separate pills read as four things that happen to be near each
other, and this is a menu. It unfolds from the bottom edge, the edge the button
is on, and the rows land in sequence from the bottom up so the whole thing reads
as one object opening rather than four arriving.

**Share and Save are new, and they come and go with the page.** Share puts
*this instance's* page for whatever you are reading on the clipboard - the
reader at `/a/<id>`, or a post's own page if it was written here - which is the
same link the comment bar's Share has always copied, and the reason to send it
instead of the publisher's URL is that the conversation is on it. Save files the
article into the reading list. Both rows disappear on a bare new tab: a Share
that copies the new tab page is not a feature.

They report in place rather than closing the menu, unlike the comment bar's
Share. The menu stays put because you may well want both, and one that shut
itself after Save would have to be reopened to then Share the same article.

**Save resolves its own title.** None of the three things "this page" can be
actually carries one - the comment thread and the reader both travel as a bare
URL, and a post travels as an address built from a username and a slug. So Save
fetches it, once, on press, and falls back to the host: the same call the reader
settled on in 1.20.4, for the same reason. A row named after its domain beats a
blank one.

**The column also deleted a layout.** The row needed a second one at 420px -
two pills and a 52px thumb target don't fit across a phone - and keeping two in
step was half the reason it went. A column is flush with whichever edge the
button is docked to either way, needs no `row-reverse`, and is the same shape
the extension will put in the corner of somebody else's page. One shape means
the two cannot drift.

**One contrast fix found by measuring, not by looking.** The pills set both an
accent background tint and accent text on hover. Carried onto a menu row that
measured **4.30:1 in the light theme** - under AA for 13px text, and the light
accent is the *darker* of the two, so the theme that looks safer is the one that
failed. Rows now tint the background and leave the label alone, which is what
`.pickerRow` in the same stylesheet already did: 15.10:1 light, 13.47:1 dark.
The keyboard focus ring had the same problem at 70% accent (2.67:1 against the
row, under the 3:1 a control boundary asks for) and is now solid.

Verified in Playwright against the real tokens, both themes, at 320/390/desktop
and docked to either side - `color-mix()` computes to `oklab()`, so this is not
a thing you can check on paper.

**Also — Explored paths was running off the edge of the reader.** Every section
in the article modal's scroller states the 720px column it sits in: the article
does, the comments do, the action bar does. The explored-paths shelf was mounted
as a bare child of the scroller and stated nothing, so it spanned the full width
of the modal while its neighbours were inset, and its heading sat hard against
the left edge where the rounded corner clipped the first letter.

It now sits in the same column. The gutter had to go on a wrapper in the modal
rather than in the shelf's own stylesheet — the column is a fact about this
modal, not about the shelf — and it is horizontal only, because the component
renders nothing on an article with no paths and a wrapper with vertical padding
would leave a band of blank space behind on every one of them.

**Also:** `shareLinkFor` moved out of `CommentsPanel` into `utils/shareLink`.
Two surfaces share it now, and the second one had no business importing the
whole comment panel to get at one function.

## v1.20.4 - The headline is the link

**2026-08-17**

1.20.1 fixed where a share link *points*. This fixes where it lets you go once
you arrive.

Following a shared link lands you in the reader, which is the right place - the
conversation is there. But the piece it is a conversation about lived behind
"Open original", a small button in the top-right chrome, next to Close. Everyone
who has ever used a link on the internet tries the headline and the picture
first, and on this page both were inert. A reader who did the obvious thing
concluded the article wasn't reachable.

The headline and the lead image now open the source in a new tab, the same
place the toolbar button goes. The title underlines on hover rather than
permanently - it is still the page's heading, and a heading that is always
underlined reads as decoration.

**Also:** the reader is handed only a URL when it opens from a shared link, so
an article that isn't a stored feed item - a hand-saved link, or a feed that has
since expired - had no title to show and rendered a blank headline. It now falls
back to the domain once the lookup settles, which keeps the heading, and the
link on it, from being an empty line.

**Also:** the author byline on a shared explore page was the last link still
building a `/u/<name>` path by hand, without encoding the username - the same
break 1.20.1 fixed in Explored paths. It now uses the shared helper, so every
profile link in the app is built one way.

## v1.20.2 - The whole discussion, not just the replies

**2026-08-17**

The pill on a card counted comments and called them comments. That was accurate
and increasingly beside the point: since 1.20.0 an article can also have posts
written about it and explore threads shared about it, and a card saying "2
comments" about a piece somebody had written a whole post on was undercounting
the very thing it exists to advertise.

The number is now the whole discussion - replies, posts, and shared explores -
and the pill says so: **Discuss** when there is nothing yet, **7 in the
discussion** when there is. Narrow cards still drop to the bare number, as they
did. Reference cards inside a post read from the same counts and use the same
wording, so the two cannot say different things about the same article.

The count is built from the same visibility rules the reader's Explored paths
list uses, in the same module, deliberately: if those two ever drifted apart a
card would promise three and the page would show two, and the reader would be
left assuming something had been hidden from them. A post the viewer may not
read still reports nothing at all rather than reporting its explores.

Posting a comment used to be able to knock the rest of the discussion out of
the number until the next reload - an open thread reports its comment total
back to the card, and that total knows nothing about posts or explores. The two
halves are now tracked separately and recombined, so replying adds one to a
number that keeps counting everything else.

## v1.20.1 - Sharing a post sends you to the post

**2026-08-17**

Share, added in 1.20.0, wrapped everything in a reader link. That is right for
an article published somewhere else: it has no page here except the reader, and
the reader is where its comment thread lives, which is the whole reason to send
that link rather than the publisher's.

It is wrong for a post written on this instance. A post already has a page -
`/u/<author>/<slug>` - with the writing itself on it, its author, and the same
comment thread, since threads key on the post's URL and the two cannot diverge.
Sharing one handed the reader a generic reader rendering a feed item *about*
the post, whose only route through to the post was the toolbar's "Open
original".

Share now sends a post to its own page and everything else to the reader. That
is the rule reference cards have always followed - see `commentsHref` in
noteEmbed - so the two now agree instead of quietly disagreeing.

The check is origin-aware, which is the part that matters: a feed can carry any
link at all, so a lookalike `/u/<name>/<slug>` path on somebody else's host is
never rewritten into a path on this instance.

**Also:** entries in Explored paths built their link to a post without encoding
the author's username. Usernames are not charset-restricted, so for some
authors the entry simply did not go anywhere. Both surfaces now build that path
the same way.

## v1.20.0 - Explored paths

**2026-08-16**

An article page now shows what people did with the piece beyond replying to it:
conversations they had about it, and posts they wrote about it. Explore threads
can be shared. And the comment menu on a card will hand you a link.

### Share, from the card

The caret beside the comment pill carried Explore and Repost. It now carries
Share, which copies this instance's page for the article rather than the
publisher's URL. The difference is the point: the Newt page is where the
conversation is, so a link you send someone arrives somewhere with comments on
it instead of at the bare source.

The row reports what it did rather than closing instantly - a copy produces
nothing to look at, so a menu that just vanished left you unsure whether it had
worked. Over plain http, where `navigator.clipboard` does not exist and a
self-hosted instance on a home network is exactly where that happens, it says
so instead of failing silently.

### An explore can be shared

Explore threads were private by construction - one person's working notes, with
no way to show anyone. They now use the same three tiers as comments and posts:
just you, friends, or anyone. A shared thread gets an address of its own at
`/e/<id>` that opens for a reader with no account, and it is read-only in the
strong sense: the route behind it cannot call a model at all, so nobody can
continue your research on your credit.

**Sharing is a dialog, not a switch, and that is deliberate.** An explore is
answered partly with your own material - Newt feeds the model your comments on
the article, *including the private ones it calls Personal Notes*, and your
reading-list notes about it - and the model quotes that back in its answers. A
thread can therefore contain writing you never meant anyone to see and have
long since forgotten was in scope. So the share dialog shows you every message
that is about to become visible, in full, before it offers you a tier. A toggle
labelled "Public" would have been one click to publish a private note.

Threads stay private until you move them, including every thread that already
exists. Nothing was widened by this release.

### Explored paths

Between the article and its comments there is now a section listing what has
been shared about the piece: explores their authors published, and posts
written about it. Each entry says whose it is, how many exchanges the
conversation ran to, and shows enough of it to tell whether it is worth
opening. It draws nothing at all when there is nothing to show, so the great
majority of articles are unchanged.

Visibility works the way it does everywhere else - public is public, friends-
only shows to friends, and a block hides it in both directions. Your own
private threads are *not* listed, even to you: a heading about what has been
shared must not show you something nobody else can see.

Posts get there because a repost is an ordinary post that opens with a
reference card, and the article it quotes lived only in an attribute inside the
post's HTML. Asking "which posts are about this article" meant a scan of every
post body on the instance. Those references are now recorded when a post is
saved, and existing posts are backfilled once at startup.

## v1.19.1 - The feed that was never unsafe

**2026-08-16**

A fix for feeds that had been refused for being dangerous when they were
nothing of the sort, an error message that says what went wrong, and site pages
that no longer stop dead at twenty articles.

### TechCrunch, and everything else on WordPress

The SSRF guard - the check that stops a feed address being used to reach
machines inside the network - was refusing `192.0.*` outright. That is one octet
too wide. The reserved parts of 192.0 are two small blocks, `192.0.0.0/24` and
`192.0.2.0/24`; the rest of it is ordinary public internet, and `192.0.64.0/18`
in particular belongs to Automattic - which is where WordPress.com and every
site hosted on WordPress VIP answers from.

TechCrunch is one of those, at `192.0.66.220`. So its feed was failing every
poll, for months, on the grounds that it was a private address. It never was.
Anything else on WordPress VIP was refused the same way, as was any site that
happened to resolve into the same range.

The feed URL was fine all along: `https://techcrunch.com/feed/` is correct and
serves valid RSS.

**A feed that has already failed 20 times has switched itself off**, which is
what that threshold is for. Upgrading does not switch it back on - nothing is
ever deleted or re-enabled automatically. Turn it on again in Admin → Feeds →
All feeds, and it will fetch on the next poll.

### An error that says what happened

"Address is not allowed: https://techcrunch.com/feed/" named the feed you were
already looking at and told you nothing else. It was also the message for four
different faults: an address that doesn't parse, a scheme we don't fetch, a
hostname that doesn't resolve, and an address deliberately refused.

Those now read differently, because they want different responses:

- `DNS lookup for "example.com" failed (ENOTFOUND)`
- `"example.com" resolved to 10.0.0.5, which is not allowed - that is a
  private, loopback or otherwise reserved address rather than the public
  internet`

The resolved address is named, since "which address, and why that one" is the
first question worth asking - and it is the part that would have identified this
bug on day one rather than after twenty failed polls.

The feed health table in the admin panel now shows the whole message. It was
being clipped to about four words, which cut off the entire explanation and left
only the part that was already on screen.

### Architecture and Interiors

Two new categories on the first-run picker and in the manager's Discover tab.
Architecture is buildings and the cities around them - Dezeen, ArchDaily,
designboom, The Architect's Newspaper, Architizer, Common Edge, 99% Invisible,
Curbed and The Architectural Review. Interiors is rooms and the things in them -
Design Milk, Sight Unseen, Apartment Therapy, Remodelista, Yellowtrace, Elle
Decor and Architectural Digest.

Art went to Culture rather than either of them, since it is not a room and not a
building: Hyperallergic, ARTnews, Contemporary Art Daily, Artnet News and Open
Culture. Design was the thinnest category on the list at four feeds and now has
eleven, with It's Nice That, PRINT, Design Observer, Nielsen Norman Group, UX
Collective, Sidebar and swissmiss.

Every one of the twenty-eight was fetched and parsed through the real fetcher
before being added, and the two behind paywalls are labelled as such. The
header comment records what failed the same check - a dead Brand New feed, a
Metropolis feed that returns nothing, a Typewolf feed whose items carry no
dates - so none of them get tried again next time.

### Site pages keep going

A site page showed the first twenty articles, and the "Load more" button under
them sits between the feed list and the things you have saved - so on a site you
had saved anything from, the bottom of the page was the saved list and the way
to see more was somewhere above it. A page announcing 214 articles and showing
20, with nothing at the foot of it, read as a broken count.

The list now loads the next page as you reach the end of it, the button stays as
a fallback, and a line under the list says how far through you are - "Showing 20
of 214 articles".

## v1.19.0 - Saved once, and something to cite

**2026-08-14**

An article belongs in a place once, machines on your own network can be
bookmarked by name, /reference can now point at what you have written as well as
what you have read - and it works in Explore, where it decides what the model
actually gets to see. The editor has colour and highlight, and a Clear
formatting button that finally removes all of it.

### The same article, saved twice

Nothing stopped you saving an article you had already saved, and the feed makes
that easy to do by accident: a publisher touches a piece and it comes round
again, looking new. The reading list ended up holding two of it, and neither
copy knew about the other.

An article is now saved to a place once. Saving it again hands back the copy
that is already there rather than making a second one - it is not an error, the
article really is saved - and the add form in the reading list says so, and says
where it is. A place means the reading list or one Library shelf, so the same
article filed onto two different shelves is still two: that is a decision, not
an accident.

The match is the canonical URL rather than the raw string, so the copy that
arrived from the river with a `?utm_source=` on the end is recognised as the one
saved from the bookmarklet - the same rule that decides which comment thread
those two share.

Filing an article straight onto a shelf from the feed is now one request instead
of a create followed by a move. That also fixes Undo after deleting something
off a shelf: the article used to come back to the reading list, because the
create had no way to say where it belonged.

### A bookmark for the box in the corner of the room

Half of this landed in 1.18.1 - an explicit `http://` survives being saved - but
only for an address with a dot in it. A machine on your own network usually has
neither: `http://nas`, `http://truenas:9000`. Those were rejected outright, and
the way a dialog rejects an address is by leaving the Add button dead, with
nothing said about why.

The dot was doing a job worth keeping: without a scheme it is the only thing
separating an address from a word, and "reading" should not become a bookmark.
So the rule now depends on what you typed. No scheme, and a dot is still
required. Type `http://` or `https://` and that is you saying this is an
address, so a single-label host is taken at its word. An `https://` typed in
front of one is kept for the same reason - dropping it stored something the edit
dialog would then refuse to read back.

Importing a bookmarks file keeps `http://` and any port too, so the things on
your network survive the trip in.

### /reference can point at your own posts

The command searched your saved articles - all of them, wherever they are filed,
including the Library and its shelves. It now searches your own posts as well,
so a follow-up can point back at the thing it follows without leaving the editor
to go and copy a URL out of the address bar. Drafts are listed, and say they are
drafts: fine to cite in a note, which is private, and a dead link in a post,
which is not.

The post being written is left out of its own picker, and posts are marked as
yours in the list - a post's byline is a person's name, which otherwise reads
exactly like a publication.

### /reference in Explore, and in the search bar

In a note, /reference cites something. In Explore it does more than that: it
decides what the model reads before it answers. A conversation could already be
*about* one article - the one its Explore button started it from - but there was
no way to say "and this one too", which is most of what a second question is.

Type `/reference` in Explore's composer and the same picker opens, over the
composer rather than in the middle of the screen. It searches what you have
saved and what you have written, and the whole archive of your feeds alongside
them - which is the half you are least likely to have filed anywhere. Pick up to
four; they sit above the composer as chips until the question goes, and stay
under it in the transcript afterwards, so a thread opened next month still says
what its answers were given.

The search bar takes `/reference` too, as the short way round: pick an article
there and it goes to Explore already attached, waiting for the question. That is
the difference from `/ask`, which sends a question that happens to have an
article behind it. This is an article in search of a question.

The articles are read at the moment you ask rather than stored, so a comment
posted since is included and one deleted since is not - the same rule the thread
source has always followed. An address Newt has no record of is dropped rather
than fetched: /reference points at things you already have, and is not a way to
ask this server to go and read the web on your behalf.

### Colour, and a clear button that means it

The editor can colour text and highlight it. Eight hues, in both kinds, from a
button on the formatting bar and on the selection bubble - the bubble being
where a selection is, and colour being a thing you do to a selection. `/colour`
opens the same panel on the caret. Each swatch is the letter A shown in the
colour it applies, or sitting on the wash it applies, so it is a sample rather
than a dot to interpret.

They are named colours from a fixed palette rather than a colour wheel, and that
is what lets each one be picked twice - once to carry on dark paper, once on
white. A word written in red at noon is still readable red at midnight. It is
also the only shape that could survive being saved: a stored `#c9333a` would
have to travel as a `style` attribute, and the sanitizer refuses those outright,
because an author writing CSS onto a span is an author restyling a reader's
page.

Clear formatting used to be the browser's own `removeFormat`, which leaves
links, code spans and - since a colour is a class - every colour standing. It is
ours now, and it means what it says: every inline mark over the selected words
goes, colours and highlights and code and links included, and the block the
selection touches comes back to body text. Headings, quotes, code blocks,
to-dos, list items and indentation all flatten to plain paragraphs.

Two exceptions, both because flattening them would lose something no formatting
button put there: a table keeps its rows and columns (its cells are still
cleared), and a reference or a gallery is left standing.

### Proofread works again on a Claude key

Proofreading a draft came back as "Claude rejected the request". So did feed
search behind Explore, though that one failed quietly and just stopped finding
anything.

Both run on the cheap utility model rather than the one you picked — a
proofread is mechanical, and paying Opus rates to find a typo is money for
nothing. For a Claude account that model is Haiku 4.5, which predates the
`effort` dial Newt sends to control how hard a model thinks, and rejects any
request carrying it. Whether the account was set to Opus, Sonnet or Haiku made
no difference: the side tasks always landed on the model that could not take
the parameter.

Effort is now something a model has to be marked as supporting before Newt
reaches for it, rather than something assumed of anything in the catalogue. A
model added later that doesn't take the dial is quiet by default instead of
broken by default.

The error was also pointing the wrong way. A refusal like that said "usually an
unknown model id", which sends you off to check a setting that was never wrong
— an unknown model id is a different response entirely, and already had its own
message.

### Explore on a phone

Explore is two columns, and on a narrow screen the thread list used to slide out
from the left behind a ☰ - directly under the shell bar's own ☰, which made two
hamburgers for one page. It also had no way out: the button that opened the
drawer ended up behind the drawer it opened.

The two columns are now two screens. Opening Explore shows your conversations
with a New chat button; opening one shows the conversation with a back arrow to
the list. Deleting the open thread from the list leaves you on the list, which
is where you were.

### Explore stops looking like a different app

The composer bar was painted in the flat page background colour, sitting on top
of the shell's gradient - so the one thing pinned to the bottom of the screen
read as an unstyled panel. It is frosted now, like the shell bar above it and
the bookmarks rail beside it, and the thread list with it.

The field grows to what you type instead of being two rows tall whether you
needed one or five, and the Ask button matches the field it commits rather than
being a pill next to a rectangle - which is the pairing the app's own control
rules exist to prevent.

## v1.18.1 - Links on your own network

**2026-08-13**

Bookmarks for things on your own network, and the reason editing any link looked
like it did nothing.

### A link on the LAN opens where it points

A bookmark saved without a scheme is opened as `https://`, which is right for
the open web and wrong for the thing on your desk. A NAS or a router at
192.168.1.15 speaks plain http, so the tile led to a port nothing was listening
on — and typing the `http://` back in did not help, because it was stripped on
the way to the save. An explicit `http://` is now kept. `https://` is still
dropped, since that is what a scheme-less bookmark already means, and keeping it
would only put "https://" in front of every tile. An address also names its tile
after itself rather than after its first number, so a new one arrives called
192.168.1.15 instead of "192".

### Edits from the sidebar that appeared not to save

This is the reason the above looked like a broken Save button. Editing a link
from the sidebar only refreshed the folder that happened to be open, so an edit
to a link in any *other* folder was written to the server and then not shown —
the panel kept the old name and address, and since that cache is also kept in
local storage, so did the next tab. Moving a link into the folder you were
looking at had the mirror-image problem: it did not appear until a reload. Both
now update the folder the link is actually in.

And a save that genuinely fails now says why, in the dialog, instead of leaving
it open with everything still typed into it and nothing said. That applies to
adding a link too, where hitting the 2000-bookmark ceiling had been silent.

## v1.18.0 - The editor stops stalling, and the server stops trusting addresses

**2026-08-13**

Mostly work you cannot see: a typing stall on phones, several things stored in
the clear that should not have been, and a hole in the rule that decides which
addresses this server is allowed to fetch.

### Typing on a phone no longer stutters

The editor was doing two pieces of work on every single keystroke that it did
not need to do on any of them.

The larger one was reading the formatting state - whether the caret sits in
bold, italic, underline or strikethrough. That is four calls into the browser,
each of which makes it resolve style against the selection, and it ran on every
selection change, which is once per character. Profiled over 700 characters of a
long note it cost more than twice the entire serialize-and-save path put
together, and it was the single most expensive thing typing did.

It is also almost always the same answer. Those four booleans are a property of
the element the caret is in, and typing runs the caret along inside one text
node without changing that - so the answer is now re-read when the caret
actually moves somewhere new, or when a selection appears or disappears, and not
otherwise. Dragging a selection wider still re-reads every time, because that is
the case where the answer genuinely does change under a still anchor.

The smaller one: deciding whether to show the "empty note" placeholder built a
complete copy of the note's text, per character, to find out whether the first
word was blank. It now stops at the first thing that proves the note is not
empty, which for a note with anything in it is the first node it looks at.

Measured on a 93KB note with the CPU throttled to roughly a mid-range phone: the
worst frame during a typing burst went from 216ms to 60ms, and total main-thread
blocking from 51ms to none. Unthrottled, the editor now holds a clean 60fps
where it previously dropped frames.

### Notes stop saving over themselves

Note saves are debounced by 700ms. On a phone, a cellular round trip routinely
takes longer than that - so a second save went out while the first was still in
the air, still carrying the revision the first one was busy superseding. The
server correctly judged the second write stale, reconciled it, and sent it back
flagged as merged. The console then re-read the whole tree and raised a
reconciliation banner, all because of a slow connection and nothing else.

Only one save is in the air at a time now. Anything typed while one is out goes
in the next, which fires as soon as the reply lands.

### Notes could grow until they silently stopped saving

The notes tree is written whole into the settings blob on every save, so the
request grows with everything you have ever written — and the general request
body cap was 256kb. Past that, every save failed with a 413, for ever. Nothing
said so: the text stays on screen either way, and the first anyone would know is
a reload. The notes stopped being saved at exactly the point there were enough
of them to be worth saving.

Settings now has its own 2MB body limit, which is around a third of a million
words of note text (images upload separately and appear in the note as URLs, so
they do not count against it). And a save that does not land now says so in the
console header, and keeps saying so until one does — with the specific advice
for the case that is fixable by hand, which is to empty Recently Deleted.

The retry that sits behind that badge backs off, doubling to a thirty-second
ceiling. It briefly did not: an earlier fix in this release re-sent a failed save
immediately, which for anything that fails *every* time would have been an
unbroken loop of failing requests for as long as the console stayed open.

### Refresh tokens and 2FA secrets are no longer stored in the clear

Two credentials were sitting in the database as plain text.

**Refresh tokens** were stored whole. Anyone reading that table - a dump, a
backup, a `pg_dump` pasted into a support thread - held every live session on
the instance, usable for up to seven days. Nothing ever needs to read one back;
the only question asked of it is "did I issue this?", which a digest answers. So
the column holds a SHA-256 now. Existing rows are converted in place by the
migration, so nobody is signed out by the upgrade.

**TOTP secrets** were stored as bare base32. That one is worse in kind: a TOTP
secret is the second factor, so a leaked table defeats two-factor authentication
for every enrolled user, permanently. Unlike a password it cannot be hashed -
the server has to read it back to check a code - so it is encrypted, with the
same AES-256-GCM box that has always protected stored LLM API keys. Accounts
enrolled before this are migrated the next time they sign in; no backfill runs.

One thing to know before rotating `LLM_KEY_SECRET`: it now also protects 2FA
secrets, so rotating it locks enrolled users out until an admin clears their
enrolment. It previously only invalidated stored API keys.

**And the server no longer logs a working 2FA code.** When a code was rejected
during enrolment, the code that *would* have been accepted was computed and
written to the log beside it - on a path any user can reach as often as they
like, by mistyping. Whoever could read logs could pass the 2FA challenge for
that account. The log now records the server's clock, which is what actually
diagnoses the usual cause, and nothing else.

### The feed fetcher goes through the same address gate as everything else

Newt refuses to fetch private and internal addresses on a user's say-so - that
is what stops a feed anyone can add from being pointed at something inside the
network. Three ways past it are now closed.

- **The feed poller was not using the gate at all.** Article pages went through
  it; the feed fetch itself, which is the older and far larger surface, went out
  with no address check and followed redirects wherever they led. Since every
  subscription on the instance is polled on a timer, that was the most
  attacker-controlled request this server makes. Every hop is now resolved,
  judged and pinned to the address that passed, the same way article fetches
  already were.
- **"Skip validation" skipped the address check too.** That flag means "I
  already know the feed address, don't go looking for it" - it was never meant
  to mean "and don't check where it points", but it did, so a subscription could
  be created for a loopback address and polled from then on.
- **An IPv4 address written as IPv6 walked straight through.**
  `http://[::ffff:127.0.0.1]/` is a valid URL that every socket stack connects
  to 127.0.0.1, and the guard was comparing string prefixes, so it read as
  public. `[::ffff:169.254.169.254]` reached the cloud metadata service the same
  way. Those forms are now unwrapped and judged as what they are, and the
  address rules gained the ranges that were missing: carrier-grade NAT (where
  Tailscale lives), benchmarking, multicast, reserved and broadcast.

### Buttons you could barely read in the dark theme

`tokens.css` has always carried a warning next to `--on-accent`: the text on a
solid accent fill has to flip with the theme, because the dark accent is a pale
lavender that only carries dark text and the light one is a deep indigo that
only carries white - and hardcoding either gives you a button that is unreadable
in the other theme.

That is exactly what had happened, in 38 places across 31 files. Primary buttons
almost everywhere - Save, Publish, Add, Follow, Post, Import, the notification
badge, the unread badge on a site tile - were painting white text on the accent.
In the light theme that is right. In the dark theme, which is the default, it
came out at **2.90:1**, which fails even the 3:1 bar for large text. They all use
the token now, which is 6.72:1 in the dark and unchanged in the light.

The same fault, one layer down, in the reds: four different ones were being used
for "destructive" (`#E5484D`, `#FF4500`, `#FF6B6B`, `#E44`), chosen by whichever
file was written when, and two places were already asking for a `var(--danger)`
that nothing defined - so they silently took their fallback and no theme could
ever reach them. There is a real `--danger` now and all four point at it. It is
the same colour in the dark theme and a deeper one in the light, where the old
values came to 3.91:1 and 3.44:1 on white and both failed.

Delete, ban, revoke, dismiss and error text are therefore one colour now instead
of four. The visible change is in the admin panel and most confirm buttons,
which wore `#FF4500` - orange-red, and the worst of the four for contrast. They
are crimson now, like everything else that means the same thing.

### Dead stylesheets

About 350 lines of CSS that nothing referenced.

The bulk of it was `EditFolderModal`, which was 335 lines of which 6 classes were
live. Feeds were edited in that dialog until v1.11.0, when they moved out of
bookmark folders into their own categories - the feed list, the inline editor and
the suggestion picker all went to the feed manager, and their styles stayed
behind. Twenty-four of its thirty class names matched nothing in the component.

Smaller leftovers from the same era: the filter-chip wrapper, active state and
count badge in the feed panel, which became a dropdown in v1.11.0; a blocked-
content overlay in the article modal; and single orphans in the console, the
sidebar, the editor toolbar and the marketing chrome.

Every class in every module is now referenced by the component that imports it,
with two exceptions that are built dynamically and were checked by hand.

### Dead code

`FilterDropdown` is gone - 200 lines of component and stylesheet that nothing
had imported since the feed filters became one dropdown in v1.11.0 and the
reading list's tag filter followed. Its own header comment still claimed both of
them as users, and two other files pointed at its stylesheet, which is the
trouble with a component that compiles perfectly and is never rendered.

Five exported functions with no callers anywhere went with it: `getAccessToken`,
`featurePathFor`, `recordErrorAsync`, `userFeedUrls`, and `checkFeed`.

`checkFeed` is worth a line of its own. It fetched a user-supplied feed URL with
`redirect: 'follow'` and no address check - the last thing in the server still
doing that after this release's SSRF work, and the only reason it was not fixed
alongside the others is that fixing it would have been rewriting code nobody
calls. Feed badges have been counted from stored read/dismissed state rather
than from a fresh fetch for several releases; this was the fetch they used to
come from.

### The feed was reading the whole river to show you ten cards

The worst thing found in this release, and it had been there a long time.

Prisma's `distinct` is not a SQL `DISTINCT`. Asked for one deduplicated page of
articles, it sent Postgres a plain SELECT with an OFFSET and **no LIMIT**, pulled
the entire remainder of the table into the server, and did the deduplicating and
the slicing there. Measured on a 38-feed account: rendering ten cards moved
**4,198 rows and 11.7MB** out of the database, 7.3MB of which was the `content`
column — full article HTML that this endpoint does not even return. Every feed
load and every "load more" paid it, and it grew with the account.

It is a `DISTINCT ON` now, which does the work in the database and returns the
ten rows asked for. The two totals beside it — how many stories there are, and
how many are unread — were two separate full scans differing only in one filter;
an aggregate `FILTER` answers both from one pass. Together, the database work
behind one page of the feed went from **166ms to 30ms**, and the 11.7MB is gone.

Every page and both totals were checked against the old implementation across
three accounts with real read and dismissed state, at six offsets each: identical
ids, identical order, no duplicates.

### A smaller first download

Nothing was code-split: every visitor downloaded the admin panel, the composer,
Explore, the notes console and all the marketing pages before the new tab could
paint, whether or not they would ever open one of them. Those are all reached by
pressing something or following a link, so each is now fetched when it is asked
for. The first load is **290KB of JavaScript down to 162KB**, gzipped, and the
stylesheet follows its component out of the main bundle too.

The one thing still on the critical path that does not belong there is the rich
text editor, which the feed drags in sideways: the comment pill on every card
comes from the same module as the comment panel, and the panel imports the
editor. Splitting the pill out would take another 44KB off, and is not done yet.

### Feed badges stop counting one query at a time

Recomputing the unread badges on a site tile issued one COUNT per bookmark, in
sequence, and it runs on every read flush, dismiss and restore. A reader with
forty feed-bearing bookmarks spent forty round trips on a badge refresh every
time they scrolled past a few articles. It is one grouped query now, and the
badges that change are written grouped by value, so a flush that clears twenty
badges is one statement rather than twenty.

Separately, every feed page load rewrote a "somebody wants this feed" timestamp
on every feed row it touched - and those rows are shared between everyone
subscribed to the same feed, so on a popular feed every reader's every scroll
was an update contending on one row. The only thing that reads that timestamp is
the scheduler's 14-day dormancy window, which cannot tell the difference, so it
is written at most hourly now.

## v1.17.0 - Explore, and reading the actual article

**2026-08-11**

### Research is now Explore

Same feature, honest name. You were never conducting research - you were asking
for more about something you had just read, which is what exploring is. The page
moved from `/research` to **/explore**, the button on an article says **Explore**,
and the avatar menu row changed with them.

Links to `/research` still work. A thread address is the kind of thing that gets
pasted into a note, and renaming a feature is not a reason to break one, so the
old path redirects to the new one instead of 404ing.

Only the surface changed. The API routes and the tables kept their old names, so
there is no migration and no risk to a thread you already have.

### Explore reads the article

The problem worth fixing in this release. Most RSS feeds publish a headline and
two sentences of teaser, not the piece - and until now that teaser *was* the
article as far as the model was concerned. It was handed a fragment, told to
treat it as the subject, and asked what the wider context was. The hedging and
the vagueness that came back were the only honest answer available to it.

So Newt now fetches the article's own page when the stored copy is too thin to
answer from, and reads the text off it. Where a publisher tags their page with
JSON-LD, that is used directly - it is their own answer to which part of the page
is the article. Otherwise the furniture is stripped and the block with the most
actual prose in it wins, which is what keeps a navigation rail from beating the
piece on raw character count.

Three things worth knowing about it:

- **The text is cached and shared.** A page is fetched once, not once per reader
  and not once per follow-up question. A page that could not be read is
  remembered too, for a day rather than a month, since most of those are
  temporary.
- **Every request goes through the same SSRF gate as every other user-supplied
  URL**, redirects included - each hop is re-checked and pinned to the address
  that passed, rather than trusting node-fetch to follow them. Anyone can add a
  feed, so the URL is effectively attacker-chosen and is treated that way.
- **When it doesn't work, the model is told.** A paywall, a consent wall or a
  dead site means the answer falls back to the feed's summary - and the summary
  is now labelled as a summary in the prompt, with instructions to say so rather
  than describe an article it hasn't seen. Confident writing about a piece the
  model never read was the actual failure mode, and this is the half of the fix
  that survives the fetch failing.

Settings → AI now says all of this under "What gets sent, and where", including
that the fetch carries no cookies and nothing identifying you.

### Explore shows you what you're exploring

A thread started from an article linked back to it with one line of grey text
under the title, which was strictly less than Newt already knew: there is a
picture, a standfirst, a publisher, a date, and a comment thread of your own. So
the article now sits at the top of the thread as the **card it deserves** -
image, source, snippet and comment count - and opening it opens the reader over
the conversation rather than navigating away from it. Six weeks later, "what was
this about?" is answered by the picture faster than by the URL.

Five fixes came with it:

- **The follow-up chips were half off the bottom of the page**, and took two
  clicks. They sat in normal flow underneath a composer that was stuck to the
  viewport, so they spent most of their life below the fold and appeared sliced
  in half on the way down to them; chips and composer are now one docked block.
  Clicking one now **sends it** rather than typing it into the box for you to
  confirm - they are already whole questions. Anything you had half-typed stays
  where it was.
- **Some chips were written the wrong way round.** Because clicking one now sends
  it as your message, a suggestion phrased as an offer from Explore - "paste one
  article's text and I'll dig in", "ask me a factual question instead" - was
  nonsense the moment you clicked it. Chips are now written as things you would
  say, and any that still come back in the assistant's voice are dropped rather
  than shown.
- **Explore stopped reporting its own plumbing.** Asked something its search of
  your feed found nothing for, it would answer with the machinery - "no
  from_your_feed block has come through" - and then ask you to paste your own
  articles in. You never see those blocks, never asked for one, and can do
  nothing about a missing one. A question with no matching articles is the
  ordinary case, and now gets an ordinary answer.
- **Ask and Condense into a post were dark text on a dark button in light
  mode.** Text on an accent fill now flips with the theme (`--on-accent`): the
  dark theme's accent is a pale lavender that only carries dark text, the light
  theme's is a deep indigo that only carries white, and one hardcoded value was
  always going to be wrong in one of them. The same fix lands on Settings → AI.
- **The page got some colour.** The brand gradient shows up as the rule under the
  title, the dot beside each turn, the spine on the open thread and the rail down
  the source card; the thinking dots stagger instead of pulsing in unison; and an
  empty thread offers a few openers instead of a blank sheet. All of it stands
  down under `prefers-reduced-motion`.

### Explore actually searches your feed now

Explore has been able to search your own subscriptions since v1.16.0, and in
practice it almost never found anything. The search it ran required *every* word
to appear in the same article - which is right for the search box, where you type
and watch the list narrow - but Explore gets one shot with no chance to loosen a
query that came back empty. It was searching headlines and teasers, around forty
words per article, for four words at once. The honest answer was nearly always
"no articles", so you got answers written from memory while the piece that
covered it sat in your river.

Explore's search now takes **any** of the terms and ranks the results, so a
partial match surfaces instead of being thrown away. Three things came with it:

- **The terms are shorter and more specific.** One or two words, weighted towards
  names - companies, products, people, places - because those are the words a
  headline actually carries.
- **Every phrasing counts.** It tries a few wordings of your question, and used to
  fill up on whichever one ran first. Results from all of them are now pooled and
  the best-matching articles win, wherever they came from.
- **The search stops at a year old.** Relevance has no sense of time, and the
  entire point of reading your feed is covering what the model is too old to
  know, so a well-matched piece from four years ago no longer beats last week's.

Explore also leans towards searching now rather than away from it. Skipping a
search you needed costs you the only current source in the conversation and you
would never know it happened; running one you didn't need costs a database query
and a few paragraphs the answer ignores. Those are not the same mistake.

### /ask works from inside Explore

`/ask` in the search bar hands your question to Explore by putting it in the
address. That works from anywhere in Newt except the one place you are most
likely to use it: on Explore itself, where the page is already open. It read the
address once when it loaded and never again, so a second question changed the
URL and nothing else. Reloading appeared to fix it, because reloading was the
only way to make the page read the address again.

It now notices a new question rather than only a first one. Three things came
out of the same fix:

- **A question from `/ask` always starts a new thread.** Asked from inside a
  thread it would otherwise have been filed as a follow-up to whatever was
  already on screen, which is rarely what you meant by starting a new question.
- **A new thread gets its own address immediately**, replacing the `?q=` that
  started it. That address is now shareable and reloadable, and reloading no
  longer starts a second identical thread - which is what it used to do.
- **Opening a thread from the sidebar updates the address too.** Reloading now
  returns you to the thread you were reading rather than the one before it.

### The articles Explore read are yours to open

When Explore searches your feed it has always said which articles it read, as a
row of small chips linking out to the publisher. Both halves of that were wrong.
These are articles from your own subscriptions - Newt already has the text and
your comment thread - so the chips are now **cards that open the reader**, the
same one the feed opens, over the conversation.

They also **stay with the answer**. The list used to live only in the in-flight
turn and vanished the moment the answer finished, so a thread you came back to
had citations you could no longer see. It is saved with the message now. Re-running
the search later would not have rebuilt it honestly anyway: the feed moves, and
some of what was read has since aged out of it.

Answers written before this update have no list to show - there was nothing kept
to show.

### Bookmarklets point at your domain

The two bookmarklets in Settings → Integrations built their address from
whatever origin the Settings page happened to be open on. That is right up until
it isn't: open Settings through a port-forward, a LAN address or the dev server
and you would drag a bookmark onto your bar that only resolves from the machine
you made it on.

They now use the server's configured public address (`PUBLIC_ORIGIN`, falling
back to `CLIENT_ORIGIN`), and show you which address that is underneath. An
instance with neither set still falls back to the current origin, which is better
than no bookmarklet at all.

### Pictures have a size

An image dropped into a note was as wide as the column, always. That is the
right answer for a photograph and a silly one for a screenshot of a single
button, so an image is now something you can size.

Click one and the bar above it becomes its size controls: **S**, **M**, **L** and
**Full**, read as a fraction of the column rather than in pixels, because "half
the width" is the question an author is actually answering. The two bottom
corners of the selected picture drag, for the times the answer is "a bit smaller
than that". Nothing is ever blown up past its own resolution - Full on a small
image shows it whole rather than blurry - and the aspect ratio is held either
way. One drag is one Ctrl+Z.

The size is stored as the image's `width` and `height` attributes, which is what
lets it survive a round trip through the server: a style attribute would not,
and deliberately so.

### Galleries

A stack of photographs, dropped in as one thing. **/gallery** in the command
menu (or the new button on the bar) takes as many files as you pick and lays
them out as a fan of cards - one face on, two leaning out behind it - with a
**+N** badge when there are more in the set than the fan draws.

Hovering a card lifts it; hovering one of the ones underneath lifts it *over* the
others, which is how you see a photo whose edge is all that is showing. Clicking
opens the whole set full-screen, where the arrow keys, the arrow buttons and a
strip of thumbnails page through it. That works wherever a gallery is read - in a
note, in a post, in a trashed note you are only looking at.

While you are writing, the stack's own bar opens it, adds more photos to it, or
removes it. Throwing out a single photo happens in the full-screen view, because
that is the only place you can actually see the one you have decided against.

A gallery is stored the way a reference card is: plain markup carrying everything
it draws, so a note written today still renders years from now off its own
attributes. The server's allowlist was widened by exactly the classes and the one
inert `data-gallery` count it needs, and every photograph in one is held to the
same https-only rule as every other image in a body.

### Selecting a line and pressing Backspace deletes the line

On a to-do item it deleted the checkbox and left every word you had highlighted
sitting there. The handler that turns a to-do back into a paragraph when you
backspace at the start of it was reading the start of a *selection* as the start
of a caret, cancelling the browser's own delete on the way. It now fires only
when there is nothing selected, which is what it always meant.

## v1.16.0 - Bring your own model

**2026-08-11**

Newt can now use an AI model, and the model is yours. There is no shared key and
no Newt account with a provider behind it: you paste your own API key into
Settings → AI, the provider bills you, and until you do, none of the features
below exist in the interface at all. That last part is deliberate - a button
that only ever opens a settings screen is an advert, not a feature.

Three providers work: **Claude**, **ChatGPT**, and anything that speaks the
OpenAI format at a URL you supply, which covers Ollama, OpenWebUI, LM Studio,
vLLM, OpenRouter and the rest. One entry rather than six, because they are all
the same wire format and six adapters would have been six copies of one file.

**Self-hosted endpoints have to be reachable from the internet.** A LAN address
- `192.168.1.50:11434`, `localhost` - is refused. This is the one constraint
people will hit, and it is not an oversight: Newt accepts sign-ups, and a server
that will fetch any URL an account gives it is a server that will map the
network it is sitting in on that account's behalf. Publish the box through a
tunnel or a reverse proxy with TLS and it works.

### Research

A new page, at **/research**. Ask a question, get an answer, keep asking. The
thread is saved and stays in the sidebar, which is the difference between this
and a chat window - research you cannot come back to next week is not research.

Every answer ends with a few suggested directions to take it next. They come
back inside the same reply rather than from a second request, and they fill the
composer rather than sending straight off, so you can edit one before asking it.

Any article or post has a **Research** button beside Repost. It opens a thread
with the article's text and the comments you can already see as context - the
ones you cannot see are not sent, which is worth saying plainly: a model must
not be able to read a comment its reader can't.

When the thread has got somewhere, **Condense into a post** turns it into a
draft and drops you into the composer with it. Private, like every new post: a
button that says condense does not publish.

### Proofread

The composer has a **Proofread** button. It reports and does not rewrite -
spelling and grammar first, then clarity, consistency, and matters of taste
last and lightly. Each finding is a quote from your draft, a reason, and a
suggestion; you make the change. A button that silently swaps an author's
sentences for a model's is ghostwriting, and it is very hard to undo after
you've accepted twenty of them.

### Asking from the search bar

`/ask your question` opens it in Research rather than sending you to a website.
With an article open, that article and its comments go up as context, which is
the whole reason to ask here instead of in another tab.

It briefly had its own overlay with a "continue in Research" button underneath.
That was one surface too many: the overlay could not take a follow-up, could not
be returned to, and its only real affordance was handing the question to the
page that could do both. So the question goes there in the first place.

The `/c` shortcut is unchanged for anyone with no model connected - it still
opens claude.ai, which is the right answer when there is no key.

### Research can read your own feed

Your model cannot browse and has a training cutoff, which makes it weakest
exactly where you are most curious: what happened recently. But you are already
subscribed to publications covering it, and Newt has been storing those articles
all along.

So when you ask about something current, Newt works out what the question is
about, searches the articles already in your feed, and hands the relevant ones
over. Answers cite them as ordinary links, and the articles consulted are listed
above the reply while it writes.

The search terms come from one call to the *cheapest* model your provider
offers, not the one answering - working out that a question about "iOS 27"
should search for "iOS 27" is not a reasoning problem. That call is skipped
entirely when you follow no feeds, when the question isn't the kind a news
archive answers, and when you turn it off in Settings → AI.

Nothing is fetched. This is a search over articles already in the database,
scoped to your own subscriptions.

### What it costs, and how to spend less

The first cut of these features had one setting for everything: a very high
token ceiling and whatever the model did by default, which on a reasoning model
means thinking hard about everything. A few questions came to real money. None
of that spend was chosen, because there was no dial.

There are four now.

**Answer length.** Brief, Balanced or Thorough, in Settings → AI. It sets how
hard the model thinks as well as how much it writes, which matters because
thinking is billed as output and output is the expensive half. Brief is not a
crippled mode - for "what is this" and "summarise this article" it is the right
answer. Balanced is the new default.

**A model picker that leads with price.** The old field was free text with a
list of suggestions, which is fine if you already know which one is cheap and
useless otherwise. Every model now shows its tier, its approximate per-million
rates, and what it costs relative to the cheapest option on that provider.
Prices are indicative and link out to the provider's own page, which is
authoritative. Free text is still there behind a link, so a model released the
week after a Newt version is still reachable.

**The cheap model does the mechanical work.** Proofreading and feed-search
planning now run on the smallest model your provider offers - Haiku rather than
Opus, mini rather than 4o - because they are mechanical jobs where the
expensive model buys nothing. Research and condensing still use the one you
picked.

**Prompt caching.** A thread re-sends its system prompt and the article it
started from on every follow-up. Those are now cached, which is the difference
between paying for them once and paying for them on every question.

And so you can see all of it: each answer says roughly what it cost, from the
token counts your provider reports. Approximate, shown only for models with a
known price, and switchable off.

Self-hosted endpoints get no cost estimates at all, which is the honest answer -
Newt has no price list for your own hardware.

### Notes for anyone self-hosting

There is one new required environment variable, **`LLM_KEY_SECRET`**. It
encrypts the stored API keys, and the server refuses to start in production
without it. Back it up alongside the JWT secrets: nothing is corrupted if it
changes, but every stored key becomes undecryptable and everyone has to paste
theirs in again.

Stored keys are encrypted at rest with AES-256-GCM and are **never** sent back
to the browser - not to the owner, not to an admin. The settings screen shows
the last four characters and nothing else, which is why changing a key means
pasting a new one rather than editing the old one.

If you run your own reverse proxy in front of Newt, the AI routes stream and
need buffering off and a generous read timeout. `client/nginx.conf` has both,
with the reasoning next to them; anything in front of that - Nginx Proxy
Manager, Cloudflare - needs the same, or answers arrive all at once at the end
instead of a word at a time.

## v1.15.0 - Two devices, one phone, and the keyboard

**2026-08-10**

### A note written in two places is no longer a note written in one

Notes opened on a computer whose tab had been sitting there since the morning
deleted the work done since. Nothing about that was a race or a glitch: the
notes tree is saved whole, so the first thing typed in that tab posted its
entire copy of the notes - the morning's copy - over everything written in
between. A complete, well-formed set of notes, from several hours ago.

Two things had to change, and only the second of them is a guarantee.

**The console goes and reads the notes again when it opens.** Settings are
fetched once, at sign-in, and nothing had ever gone back to look. So a tab left
open was showing an old tree and had no way to find out.

**And a save now says which version it was based on.** The server hands out a
revision number with the notes and takes it back with every write. When it
matches, the write is stored as sent. When it doesn't - or when it isn't sent at
all, which is what a tab running older code looks like - the two versions are
merged instead of one replacing the other:

- A note both sides have is resolved by when it was last edited. The later text
  wins.
- A note only the writer has is new work, and is kept.
- A note only the server has is work the writer never saw, because it was
  written after that page loaded. That is kept too.

The last rule is the one that costs something. A *permanent* delete - Recently
Deleted, then Delete for good - made in a tab that is behind looks exactly like
a note that tab has never heard of, so the note comes back. That is the right
way round: an unwanted note that reappears is a nuisance, and a wanted one that
vanishes is gone. Ordinary deletes are unaffected; those leave the note in place
with a stamp on it, and merge like any other edit.

When a save does get merged, the console says so and takes the result on board,
including any note that arrived from the other machine - without disturbing the
sentence being typed, which is newer than either version and wins on that basis.

### The keyboard stops sitting on top of what you are writing

Text being typed in a note on a phone kept disappearing under the keyboard.

The console is a fixed, full-height panel, and a fixed element is laid out
against a viewport that iOS does not shrink when the keyboard comes up. So the
console was still full height, the writing surface still ended at the bottom of
the screen, and the bottom third of it was behind the keys - along with the
caret, which is generally the part you are looking at.

Newt now measures the keyboard and stops the console at the top of it. The
caret is scrolled back into view when that happens, because the line that was
two thirds down the editor is off the end of a shorter one. The reading list,
which is also full-bleed on a phone, gets out of the way the same. This is
measured rather than declared: the one-line viewport setting that would do it
is Chromium-only, and the phone this was reported on runs WebKit.

### The reading list stops sliding sideways

Articles drifted left and right under a vertical swipe.

A list-layout row is built from parts that all refuse to shrink - the byline,
the two action pills, the delete button - with only the headline giving way. On
a 360px screen they want around 500px between them, so the row overflowed, and
a container that overflows sideways becomes a sideways scroller. Vertical swipes
on a two-axis scroller drift. The Visited pill is the last 68px of that total,
which is why it looked like the cause of it.

Rows wrap now: headline, byline, controls, a line each. Deliberately three lines
and not two - sharing a line between the byline and the controls means one of
them has to give, and shrinking the byline erases the publisher's name while
letting the line break where it likes makes a row two lines tall or three
depending on whether that article happens to have been visited. It is still
comfortably the densest of the three layouts. The scroll area is also nailed to
one axis, so nothing can bring the drift back.

### The Save menu comes up from the bottom on a phone

Pressing the caret beside Save appeared to shove the page upward and open
nothing.

It was doing exactly that. The menu opens upward, because the button is at the
foot of a card - and the cards scroll inside a box, so a card near the top of
that box had its menu cropped by the box's own edge. Focusing the first item
then scrolled the list to bring the cropped menu into range, and the handler
that closes a menu when its list scrolls away closed the menu that had caused
the scroll.

Below 640px it is a sheet at the bottom of the screen instead: fixed to the
viewport, so there is nothing to crop it and nothing to scroll it into view, as
tall as the list of folders needs, and where a thumb already is. It also stays
open while a new folder is being named, which the keyboard's own scroll used to
close.

### Adding an article by URL

The URL field was a plain text field, so a phone treated an address as prose -
capitalising it, autocorrecting the host to the nearest English word, and
offering a space bar where the slash should be. It says it is a URL field now,
in the reading list and in Add Link both. Typing `verge.com/article` without a
scheme still works.

### The refresh button turns up after the phone has been asleep

Picking up a phone after a couple of hours gave a feed with no way to refresh it
- which is the page that most needs one.

The button was scheduled by a timer set fifteen minutes ahead, and a sleeping
phone suspends the page. Depending on how long it was out, that timer fires
late, fires at once on waking, or never fires at all because the page was
discarded and restored with its timers gone. How old the page is is now read off
a stored timestamp, which survives all of that, and it is re-read on every way a
page can come back: switching tabs, a back/forward-cache restore, and the window
simply regaining focus. Those are three different events and none of them
substitutes for the others.

### Find and replace stays under the toolbar

In the blog editor, stepping through search results scrolled the field being
typed in off the top of the screen while the formatting bar stayed put. The find
bar is sticky now, and comes to rest against the bottom of the toolbar - a
distance that has to be measured rather than written down, since the toolbar
wraps to as many rows as the width allows and grows another whenever the caret
is in a table.

### The welcome screen offers the whole list

Picking feeds on a new account showed one or two publications per heading — a
short list drawn from a longer one, on the reasoning that a directory is a poor
welcome. What it actually did was hide most of the list from the only person who
has never seen it, and leave eleven categories looking like they held a couple
of feeds each.

All of them are on that screen now, grouped under their category, with the
"Select all" that was already there for anyone who wants a whole heading. It
scrolls; that is a smaller cost than not knowing what is on offer.

Sport is now **Sports**, which is what it should have been called, and two more
feeds join it: CBS Sports and Yahoo Sports. The rename only affects categories
created from here on — a category already made from the old list keeps the name
it was given, and can be renamed in Manage feeds.

### A bookmark's menu stops disappearing behind the reading list

On the panel layout, the ··· menu on a tile in the bottom row opened straight
into the reading list panel beneath it — and behind it. Edit and Delete were
the two entries far enough down to be covered.

The menu had a layer set that should have carried it over the top, and it never
applied: lifting a tile under the cursor is a `transform`, and a transformed
element becomes the ceiling for everything inside it. So the menu was only ever
sorted against its own tile. The tile is what gets raised now, while its menu is
open — above the reading list and the feed under it, below the search bar it may
scroll past.

### A folder can be made while you are saving a link

Adding a bookmark offered the folders you already had and nothing else. If the
site in front of you didn't belong in any of them, the link had to be abandoned
— close the dialog, make the folder from the sidebar, then start again and
retype the address.

**Add a link** now ends its row of folder chips with **+ New folder**. Choosing
it opens a name field and the same twelve colours a folder is picked from
anywhere else, in place, with the address you typed still on screen. The folder
it creates is selected on the way back, so the link lands in it — and the page
moves to that folder once the link is saved, which is where the thing you just
filed now lives.

It is inline rather than a second dialog stacked on the first: one of those
would have covered the half-filled form it was opened from.

### Newt pages can now be found

Every URL Newt served carried the same title — *"Newt - a new tab worth opening"* —
and an empty page underneath it. That is what a search engine saw at a post's
address, and what Slack, Discord and iMessage saw when someone pasted a link:
nothing to draw a card from, so every Newt link anyone has ever shared unfurled
as a blank rectangle.

Public pages now describe themselves. A post carries its own title, its excerpt,
its cover image, its author and its dates; a profile carries the author's name
and post count; a tag carries what it is a tag for. Nothing about the app
changes — the page you see is the page you saw — but a link to it is no longer
anonymous.

**Comments are part of the post.** Public comments on a post are now rendered
into that post's page, which is where they belong: a comment answering an
article is about that article's subject, and the same comment listed on its
author's profile is not about anything. Profile comment tabs stay out of search;
so do `/a/` thread pages, which are discussions of *other people's* articles and
have no business competing with them.

**Your posts have an index.** A profile lists an author's posts as ordinary
links, with real Previous and Next pages. That sounds like nothing, and it was
the single largest gap: the app's own profile uses infinite scroll, and a search
engine cannot press "load more" — so everything below the first screen of every
author's work was unreachable no matter how good the description was.

**Tags are places.** `#editors` on a post used to lead to that author's other
posts about editors. It now leads to `/t/editors` — everyone's. Each tag page is
also a feed, so a tag is something you can follow, in Newt's own reader or
anywhere else. The narrower view is still on the author's profile.

**A front door.** `/recent` lists the latest public posts. Being on it is earned
rather than automatic: an author needs 2FA enabled, more than one post, and no
report a moderator has upheld in the last 90 days. That is not about quality —
it is that a page listing everything new, on a site anyone can register for, is
worth spamming, and the cost of spam lands on everyone's pages rather than the
spammer's.

There is deliberately no "hide from search" setting. Public, friends and private
already say what they mean, and a fourth axis would have made a clear choice
muddy. What that does mean is that un-publishing has to work properly, so a post
that stops being public now answers a real 404 rather than a page that says
"not found" while quietly telling Google to keep it — the difference between
leaving the index and staying in it forever.

Two more things, for the record. Newt's sitemap holds off on accounts less than
a day old that have not enabled 2FA: their posts are still public, still
linkable and still unfurl, they are simply not handed to Google on day one.
And model-training crawlers — GPTBot, ClaudeBot, CCBot and the rest — are turned
away by default. That is reversible with a single setting if you self-host and
want it the other way; the default is the one that can be changed its mind about
later.

### A bookmarked site asks before it joins your feed

Saving a bookmark used to go looking for the site's feed and subscribe you to it
without saying so. That guess is right often enough to be tempting — you bookmark
the sites you read — and wrong in a way that was hard to trace: a link to a shop,
a bank or a ticket site would quietly start dealing its marketing blog into the
river, and the only place that said where it came from was Manage feeds.

Now it asks. When the site behind a new bookmark turns out to publish a feed, a
small card appears in the bottom corner — *"The Verge publishes a feed. Follow
it?"* — with **Follow** and **No thanks**. It waits a few seconds and then goes
away on its own, and waits longer than that if the pointer is on it. Escape
dismisses it. Saying no just closes the card; nothing is remembered against the
site, so the offer is still there in Manage feeds under "from your bookmarks".

Nothing asks twice about a feed you already follow, however it was spelled when
you added it, and nothing asks at all if RSS is turned off in Settings. The
unread badge on the tile is unaffected either way: that only ever needed to know
where the feed was, not whether you subscribe to it.

One thing that was missing before: a feed reached this way is now checked against
the blocked-domain list, which the *Add feed* box has always done and this path
never did.

### Search reaches the whole feed, not the last two days of it

Searching for an article you know you read and not finding it was not a ranking
problem. The article was not in the data being searched.

Search ran entirely in the browser, over a snapshot: when the page loaded it
fetched the 200 newest articles across every subscription and filtered that
array by substring. Two hundred sounds generous until you count what a dozen
active feeds publish in a day. Anything older than roughly a day or two of your
own river had fallen out of the window, and no headline you could type would
bring it back — while the same article was still sitting in its feed, one click
away, which is exactly how you'd find out.

Search now runs on the server, against every article in every feed you follow,
as far back as the database goes. Three things change with it:

**It reads the summary, not just the headline.** A local paper's piece titled
*"District votes on Maple and Oak"* is about a school closing whether or not it
says so above the fold.

**It matches words rather than letters.** "school" finds "schools". Partial
words match too, which is what finally connects a search for *closing* to a
headline about a *closure* — the two don't share a stem, but they share a
beginning.

**Results are ranked, and a headline beats a passing mention.** A match in the
title counts for several times a match in the summary, so the article about the
thing comes before the weekly roundup that mentions it.

`#tag` searches work the same way and now reach the whole archive too, matching
tags that start with what you typed.

### A search result opens in Newt

Picking an article from the search box used to hand the browser straight to the
publisher. That is the right destination eventually and the wrong one first: a
result you picked out of a dropdown is usually a *was this the one?*, and
answering it shouldn't cost you the page you were on.

Articles now open the reader — the piece, its comments, and the save controls,
with **Open original** there when you do want to go. A post written on this
instance opens its own page instead, since that page already is the Newt page
for it; the reader would only show a syndicated copy of something we host. The
badge on the result says which you'll get, *Article* or *Post*.

Bookmarks are unchanged. A bookmark is somewhere you've already decided to go.

Two things worth saying plainly. Searching only ever looks at feeds **you**
subscribe to — feed articles are stored once and shared by everyone on the
instance, so this is enforced by deriving the search from your subscription list
rather than by filtering afterwards, and there is a test whose only job is to
fail if that ever stops being true. And articles you've dismissed are included:
waving something out of the river is not the same as saying you'll never look
for it, and a search box that hides what you're asking for is not one you'd ask
twice.

## v1.14.0 - The feed asks before it moves

**2026-08-07**

### One card per story

Articles were appearing twice. Not a rendering fault - the feed genuinely held
two of them, and there are two ordinary ways for that to happen:

- **One publisher, two feed addresses.** `arstechnica.com/feed` and
  `feeds.arstechnica.com/arstechnica/index` are different subscriptions carrying
  identical articles. Nothing stops you following both, and nothing said you had.
- **Aggregators.** Daring Fireball or Hacker News links to a piece you also
  follow at the source. Both feeds delivered it; both were right to.

Each copy is its own row and has to be - articles are shared between everyone on
the instance, and read state hangs off the row. So the river now shows one card
per *story*, keyed on the canonical article URL: the same key comments have
always threaded on, which is why a duplicated article shared its comments while
appearing twice. On the account this was found on, 76 duplicate cards went.

The copy kept is the one that surfaced most recently. That is the only coherent
choice in a reverse-chronological feed - keeping the earliest would file a story
that resurfaced this morning back at its original date, halfway down the page,
where nobody would find it.

Two things had to change underneath for that to be stable rather than merely
usually right:

- **Read and dismissed now apply to the story, not the copy.** Otherwise
  dismissing a card would hide the copy you pressed and promote its twin into
  the same slot on the next load - the article would come back, once, for no
  visible reason. Marking read had the quieter version: the Unread count
  disagreed with the list under it.
- **The tiebreak between two copies is no longer `fetchedAt`,** which is
  rewritten on every poll and rewritten *en masse* by a 304. The winner changed
  from one refresh to the next, so a card swapped its title and source, and a
  story you had read came back unread. It uses `firstSeenAt`, which is written
  once.

The totals count stories too, so "Load more · N remaining" and the Unread chip
describe the feed you are actually looking at. Those two counts are the only raw
SQL in the server: `COUNT(DISTINCT …)` is the one thing Prisma cannot express
without shipping a row per story to the process to call `.length` on.

Not everything is caught. Nine articles in the same sample were the same piece
published at genuinely different URLs, which no key derived from the address can
match up.

### Nothing arrives while you're reading

The feed used to be whatever the server had when the page was drawn, and the
only way to find out whether anything had happened since was to reload the whole
app. Now it counts.

An open feed asks every few minutes - and immediately when you come back to a
tab you left open - whether anything has landed since it was drawn. If something
has, a pill says so. Nothing is inserted until you press it. That is the whole
design: articles appearing under the cursor push down what you were reading and
change where your next click goes, so arrivals are announced rather than
performed. The pill is fixed to the top of the window rather than sitting in the
page, because a banner in the flow would shove the grid down to tell you that
nothing had shoved the grid down.

Pressing it redraws from the top and **keeps the filters you set**. Switching
category still clears them - a site you picked in Tech usually isn't in Local -
but asking for new articles is not asking to be put back at the start of your
own view.

### A refresh that turns up when it's wanted

The count only reports what the background refresher has already collected, so
on its own it would say "nothing new" about a feed nobody had polled in
twenty-nine minutes. Something has to go and ask the publishers.

That something is **not a toolbar button**. A page drawn a minute ago has
nothing to refresh, and a permanent control implies otherwise - it invites
pressing, and every press fans out into outbound requests to answer a question
with no answer in it. So once the page has been open for fifteen minutes, a
**Refresh feed** button appears floating at the bottom of the window. Using it
resets the clock and it goes away again.

It stays out of the way while the new-articles pill is up: at that point they
would be two buttons competing to be pressed, and the pill is the better one -
it already knows there is something to show. The two are complementary rather
than alternatives.

Feeds checked within the last minute are skipped server-side, so leaning on the
button costs nothing.

Counting "new" turned out to need a new column. `fetchedAt` looks like the right
one and isn't: every refresh rewrites it, and a 304 rewrites it for *every* item
in the feed at once, to stop the cleanup sweep deleting a feed that simply
hasn't published lately. Counting off that column would have reported an entire
unchanged feed as new. `firstSeenAt` is written once, when an item is created,
and never again.

### The filters are a box; the actions are above it

"Mark all read" was a double-tick in a row of filter chips, dressed exactly like
them, and on a narrow window its label dropped and the glyph was all that was
left - an unlabelled button that marks every article you have. One of those
controls is undoable and the other is not, and they were the same shape.

They're two bands now. Actions on top, right-aligned: Mark all read, Manage
feeds, and the layout switch. The things that narrow the feed sit underneath in
a box of their own, which is what makes them read as one set of controls for one
purpose. "Mark all read" keeps its words at every width; only "Manage feeds"
goes icon-only when the row runs short - you set your feeds up once.

### Making a category is where you go looking for one

Creating a feed category was a field pinned to the bottom of the Following tab,
below every subscription you had. Filing a feed somewhere new meant scrolling
past the whole list, naming the category, scrolling back up, and choosing it
from a menu you had been standing next to the entire time.

It is in that menu now - a **+ New category…** entry at the foot of the category
dropdown, in both places the dropdown appears: the add-feed row, and a feed's
own editor. Choosing it swaps the menu for a name field, and the category it
creates is selected on the way back, which is the choice you were trying to make
when you went looking for it.

A native dropdown holds strings, not text fields, so the entry has to be a verb
sitting among the destinations rather than another destination. It is last in
the list for the same reason.

### The list layout is a list again on a phone

List and Cards looked the same on a phone, and the rule doing it said why: "a
row with no width to spare is just a card - let it stack." So it stacked, with
the full-size headline, the meta on its own line, and the action strip back with
its hairline. But a phone is where a dense list earns the most, because it is
where the least fits on screen - stacking took the one layout meant for scanning
and made it the layout meant for reading.

It stays a row that wraps now: the headline claims the first line, everything
else shares the line under it. An article costs about 135px instead of about
270px - four on screen where there were two.

It isn't one line per article, and deliberately so. The comment and save
controls are 44px because that is what a thumb needs, and the labels stay
because an unlabelled bookmark glyph is the same guessing game the feed's
toolbar was just rid of. Trading those away would buy one more article per
screen and cost more than it bought.

### Feeds that weren't findable, and one that was arriving empty

Paste a YouTube channel, a Bluesky profile, a subreddit or a GitHub repo and
Newt now finds the feed. All four publish perfectly good ones; general discovery
just couldn't get to them.

- **YouTube** advertises its feed 730 KB into a 2.5 MB page, well past what we
  read. A `/@handle` is resolved through the page's canonical link - deliberately
  *not* the `"channelId"` in the inlined JSON, which on a channel page belongs to
  a recommended channel in the sidebar and would subscribe you to a stranger.
- **Reddit** advertises nothing and hides its feeds behind a `/.rss` suffix,
  which neither half of discovery looks for.
- **GitHub** repos offer releases, falling back to commits so a project that
  hasn't cut a release yet doesn't resolve to an empty feed.
- **Bluesky** was already discoverable - and was silently delivering nothing.
  Its posts have no `<title>`, because they're posts, and the parser dropped
  every item that lacked one. A titleless item is headlined by its first line
  now, the way every other reader shows them.

That last one uncovered a second bug it was hiding: hex character references
(`&#xA;`, a line break) were never decoded, only decimal ones. Bluesky writes
every line break that way, so its titles arrived with the escape sequences
printed in them - and it would have been affecting any feed that used hex
entities anywhere.

### Your YouTube subscriptions, without your Google account

Type a YouTube address into Manage feeds and it offers, on one line, to bring
over everything you subscribe to. Take it up and it explains how: export your
subscriptions from Google Takeout, drop `subscriptions.csv` in, and the channels
arrive as a pickable list filed under a YouTube category. It folds away again
once used.

The explanation is only ever shown to someone who has just typed a YouTube
address. A paragraph about Google Takeout has no business sitting open in front
of people who were never thinking about YouTube.

A file rather than a "Connect YouTube" button on purpose: YouTube won't name
your subscriptions without an OAuth grant through the YouTube Data API, which
means a Google Cloud project, a client secret in the deployment, a consent
screen in review, and a standing read-scope on your Google account - a great
deal of machinery, and a permanent one, for a list that changes a few times a
year and that Takeout hands over as a 2 KB file. The file is read in the
browser; nothing leaves it until you pick something and press Follow.

### More to follow

The suggested list has grown from 15 feeds to 61, and from four categories to
eleven - Programming, Design, Business, Gaming, Sport, Health and Cars join
Tech, News, Science and Culture. Every entry was fetched and confirmed to return
items before it went on the list, and the ones that didn't survive that check
are named in the source so nobody re-adds them: AP News now answers 401 to its
own RSS address, New Scientist refuses a non-browser user agent, and Sports
Illustrated's feed is gone.

Paywalled publishers are on the list rather than excluded from it - the FT, the
Economist, the NYT, Bloomberg, WSJ, Stratechery, the New Yorker, the Atlantic
and others - because their feeds are useful even unpaid, and leaving them out
would drop a good deal of the best writing on the web. What is not acceptable is
finding out at the wall, so each one is labelled where it is offered:
**Subscription** for all of it, **Partly paywalled** for a publisher that allows
a few free reads. The two are kept apart deliberately; flattening both to
"paywalled" would make a metered publisher sound like a locked one.

The first-run picker doesn't show all of them - it offers 18, spanning
every category, because that screen has to feel like a beginning and stops
working as forty-odd choices across eleven headings. The full list lives in
Discover, which is where you go when you *are* browsing.

### A broken feed now stops being fetched

Nothing ever gave up on a feed. A URL that had answered 404 for a month was
still being fetched every thirty minutes for as long as one subscriber kept
opening it, and because articles expire after seven days, what they were opening
was an empty entry that never explained itself. The admin panel could see the
failure count climbing and there was nothing to do about it short of deleting
the feed - which is the wrong lever, since a dead URL is usually a moved one and
the feed row is what everyone's subscription points at.

So there is now a middle setting. After **twenty consecutive failures** - about
ten hours of a feed being continuously broken, well past a bad morning at the
origin - the feed switches itself off and stops being fetched. Nothing is
deleted, ever, automatically: the feed, its subscriptions and its whole refresh
history stay exactly where they were, and switching it back on is one button and
retries immediately. Admins get one notification when it happens, separate from
the repeating "this feed is failing" alert, because it is the message that means
articles have actually stopped arriving for everyone subscribed.

The **Feeds** tab shows why a feed is off rather than only that it is, since the
three reasons want different responses - it gave up, an admin switched it off,
or its domain is blocked.

### Sorting and filtering the feed list

The feed list sorts by any column - subscribers, stored articles, failure count,
last checked, last success, title, address - and filters by All, Healthy,
Failing, Switched off, Blocked or Dormant. Both happen on the server, so they
order and narrow *every* feed on the instance rather than the page that happens
to be loaded, which is the same reason search already worked that way.

Failing and Switched off are deliberately separate. They were one thing before
this release, and folding them together now would bury the handful of feeds that
need a decision among the many having a bad hour.

### Blocking domains

There is a blocklist. Two shapes, because there are two questions:

- **example.com** blocks that domain and everything under it - news.example.com,
  feeds.example.com - but never notexample.com.
- **.xyz**, with the leading dot, blocks a whole domain extension.

Matching is on whole labels in both cases. The obvious implementation - does the
hostname end with this text - makes a rule for `example.com` block
`notexample.com`, and `.ru` block anything ending in those two letters. That
kind of over-block is silent: nobody reports a feed they were never allowed to
add in the first place.

A rule applies to feeds that already exist, not only to new subscriptions.
Adding one switches off everything stored that matches it and says how many,
because a block that only closed the front door while the server carried on
fetching the host would be a block in name only. New subscriptions are checked
against the *resolved* address rather than the one typed, so a shortener or a
redirect through a clean domain doesn't walk past the rule, and an import skips
just the blocked entries instead of failing the whole file.

Removing a rule doesn't automatically bring those feeds back - it asks. A block
usually outlives the rule that expressed it, and quietly restarting fetches to a
host somebody objected to is not a decision to make on anyone's behalf.

## v1.13.1 - The foot of a card

**2026-08-06**

### The staircase at the foot of a card

Comment and Save sit at the foot of every feed and reading list card, one at
each end of a row. When the card was too narrow to hold both, Save dropped to a
second line - and stayed pinned to the right edge, because the thing putting it
there was a margin that survives the wrap. So you got a step: Comment at the
left of one line, Save at the right of the next, with the hairline above them
and nothing else on either.

The row does the aligning now, which means both ends know when they've wrapped.
And below the width where the two genuinely don't fit, each pill takes the whole
line, which is a better target anyway.

That rule used to be a `max-width: 380px` media query, and that was the actual
bug: a card is between 200px and 400px wide no matter how wide the window is,
because the grid packs in as many columns as will go. The one case that breaks -
a narrow card on a big screen - is the one a viewport query can never see. It
asks the card now.

The read time went the same way while it was in view: "· 3 min" was breaking
across two lines on a tight card. It stays whole, and the publisher's name gives
up the width instead, which it was already set up to do.

## v1.13.0 - Finding things in Settings

**2026-08-06**

### The sections are a list, not a row of tabs

Settings has grown six sections and thirty-odd controls, and on a narrow window
they were a row of tabs across the top: six shrunken labels sharing the width of
a phone, each one a small target next to five others. Wide windows already had a
rail down the left, which is the shape that works - so now that shape is the
rule, and the narrow case is a drill-down rather than a squeeze. You get the
list of sections, you pick one, and the panel takes over the window with a Back
button to return. The section list and a section are never on screen together
down there, because there isn't room for both to be legible.

The breakpoint is 720px, and it's watched in JavaScript rather than done in CSS
alone: the two layouts are different trees, not the same tree restyled.

### Search

A field above the section list, and it looks for the individual setting rather
than the section holding it. Searching "2fa" finds the authenticator, "dark"
finds the theme, "new tab" finds both the one about search results and the one
about bookmarks - each result says which section it lives in, since those two
otherwise read identically.

Picking one goes to the section, scrolls the control into the middle of the
panel and rings it for a moment. Reading is a long page; being dropped at the
top of it and told the setting is *somewhere below* is not an answer.

### It opens where you'd expect

Opening Settings landed on Search - the second section - because that was the
default when Search was the first thing in the list. It opens on Account now,
which is where the list starts. Opening it from "Edit profile" still goes
straight to Account, including on a phone, where it skips the list entirely:
the caller named a section, so it means it.

### The scroll stays in the panel

Scrolling inside Settings moved the feed behind it instead - past the end of a
section the leftover scroll was handed to the page underneath, and a wheel over
the dimmed area went there directly. The page behind is now held still while the
panel is up, and the panel's own scroller keeps what it's given.

### On a phone, a big panel is the screen

A dialog is a card floating on a dimmed page, and the dim is how it says there
is something behind it. On a phone there is no room to say that: the margin, the
border and the shadow are drawn out of the same 390 points the content is
fighting for, and the notes console was spending a rounded frame's worth of
clutter on every edge to hold a window that had nothing beside it anyway.

So the large panels take the whole screen below their narrow breakpoint -
Settings, the admin panel, the notes console, the backtick console, the article
overlay, Manage feeds, Notifications and the first-run feed picker. The reading
list and the article reader already did; this is the rest of them following.
Each keeps a visible way out, which is the thing the backdrop was doing before:
a ✕, or Back where a panel is one level down. The backtick console had neither
a ✕ nor an outside to click once it filled the screen, so it has one now, in
place of the keyboard hints that a phone can't use.

The small form dialogs - add a link, new folder, edit a bookmark, save an
article, report something - stay as dialogs. Three fields blown up to fill a
screen reads as heavier than the job is, and they already fit.

### Bookmarks on a narrow window

Below 900px the bookmarks rail moves into the hamburger, where it was a 272px
dropdown capped at 72% of the screen height. The rail carries a pin grid, so
width is what it can least afford to give away, and a folder list is exactly
the thing that wants height. On a phone it's a sheet now: full width, filling
everything under the bar, with a ✕ of its own. The bar stays put above it, so
the button that opened it is still where you left it.

### The admin panel on a narrow window

Eight tabs in a 180px rail beside a table of users wants about 900px before
either half is readable, and there was nothing telling it what to do below that.
It gets the same treatment Settings did: the rail becomes a list you drill into,
one tab at a time, with Back and ✕.

### The feed stops introducing itself

The "FEED" heading named the only feed-shaped thing on the page, and the number
beside it counted every article ever fetched - a figure that only goes up and
that answers a question about the database rather than about your reading. Both
are gone. What's left to read is the unread chip's job, and it sits directly
below where they were.

### Opening an article marks it read

Read state only ever came from scrolling: an article counted once it passed the
top of the screen. So opening the last card on screen, reading the whole thing
and coming back left it unread, because nothing had scrolled anywhere. Viewing
an article is the stronger signal of the two and it simply wasn't wired up.

Now it is - opening the reader, or following the title or the cover image out to
the site, marks that article read. Middle-clicking into a background tab counts
too. This happens whether or not "Mark articles read as you scroll" is on: that
setting is about what scrolling past does, not about whether reading counts.

### Saved articles show which ones you've opened

Coming back from an article used to put a prompt across the head of its card -
"Done with this?", a Keep, a Remove and a countdown bar draining away. It asked
a question at the worst possible moment, it covered the controls you were most
likely to want next, and to deliver it at all the reading list had to force
itself open on your return.

It's gone. In its place the card does what a followed link has always done: it
goes quiet. A saved article you've opened fades back - dimmer surface, a muted
headline, cover art at about half strength - and carries a small "Visited" tag
at the end of its meta line. Pointing at the card brings it all the way back,
because visited is a resting state, not a verdict. Favorites keep their gold.

The tag is there as well as the fade, not instead of it: a fade only says
"visited" when there's an unvisited card next to it to compare against, and it
says nothing at all if you can't pick up a small shift in opacity.

Nothing is filed or deleted for you, and nothing asks. The mark is kept in this
browser rather than on your account - the same bargain every browser makes with
visited links - so it shows up the instant you click rather than after a round
trip, and it doesn't follow you to a different machine.

### The shelves stop running off the edge

The row of shelves at the top of the reading list held its one line by scrolling
sideways. That works under a thumb and is close to invisible under a mouse:
there was no scrollbar, no arrows and nothing at the edge to say the row carried
on past the last chip you could see. A folder off the end of it was a folder you
didn't have.

Nothing in that row scrolls now. It measures what it can actually show and folds
the rest into a menu at the end - "3 more", and everything inside it with its
colour and its count, the same as on the rail. If the shelf you're looking at is
one of the folded ones, the menu button wears its name instead of the count, so
the row still says where you are. Narrow the window and shelves move into the
menu one at a time; widen it and they come back out. The reading list itself
never leaves the rail.

### "Save article" is "Add"

The button that adds an article by URL said "+ Save article", which was the
third thing on that screen called Save: every card has one, so does the reader,
and both of those file an article you already have onto a shelf. This is the
only control in the room that brings a new one in, so it says Add, and so does
the button that commits the form it opens.

It also looks like a button now. It was borderless accent text sitting between
the Filters chip and the layout switch - the one control in that row shaped like
a link that had wandered in. Same pill, same height, same border as its
neighbours, and Cancel takes exactly its place while the form is open rather
than shifting the row.

### The switches slide

The layout switch - on the feed, in the reading list and on a site page - and
the visibility switch in the post composer both said which option was on by
painting one segment and unpainting another in the same frame. The selection
teleported: two things to notice, and nothing joining them, so a three-way
switch never quite told you it was you who moved it.

They have a highlight that travels now. It slides from segment to segment, and
on the visibility switch it grows and shrinks on the way, because Public,
Friends and Draft are three words of different lengths - the box is measured
rather than stepped, so it also holds together when that switch drops to bare
icons on a narrow window.

Nothing animates on arrival. A control that opens on its third segment starts
there rather than sliding across to it, which would be claiming something had
just changed. And "Reduce motion" turns the travel off entirely: the highlight
still moves, it just stops taking time about it.

### The feed's controls are one row

"Mark all read" and "Manage feeds" sat in a right-aligned strip of their own,
with the filter chips starting at the left margin underneath. Nothing was ever
on the left of that top row, so the two rows shared no edge and the buttons
floated above a page-wide gap.

They're all feed-level controls doing the same job, so they're one row now:
what narrows the feed on the left, what acts on the whole feed on the right,
with the layout switch at the end. That fixes the alignment and gives the
articles back a whole strip of vertical space.

On a phone there are six controls and no arrangement of them fits on one line,
so the row wraps - but it wraps to the left, under the chips, instead of being
shoved to the far right of a line of its own. Right-aligning it was how the
original gap got in, and an auto margin was quietly recreating it one breakpoint
down. The two buttons also drop their labels there and keep their icons, with
the words still on them for a screen reader.

Those icons were 12px, which is fine as an accent beside a label and far too
small once the icon *is* the button - they were specks in a 40px square. They
are sized to the control now, here and in the layout switch, whose three
segments were mostly empty space around a 13px glyph.

### Everything you press is the same size

The reading list's toolbar was the clearest case: the favorites chip, the
Filters chip and the layout switch sat in one row at three different heights,
and the two chips rode above the switch rather than level with it. On a phone
the gap widened, because two of the three grew for a thumb and the other two
didn't - the layout switch had no touch size at all, and the favorites pill came
out 8px shorter than the chip beside it.

That happened because every component picked its own numbers, so the answer is
not to re-pick them here. There are three heights now, in `tokens.css`, and each
control names the one it wants: nested controls like the Undo inside a dismissed
card's pill, standalone ones like chips and switches and icon buttons, and
fields with the buttons that commit them. Each grows on touch, all at once, so a
row that lines up with a mouse lines up with a thumb.

The numbers come from the shell bar, which was already the one place where every
control agreed - so the bar you look at on every screen didn't have to move for
the rest of the app to line up with it. What did move: the filter chips and
active-filter pills on the feed and in the reading list, both layout switches,
the favorites control and its manager, the filter dropdowns and every row inside
them, the shelf rail, the save and comment pills at the foot of a card, the card
action buttons, close buttons, the ··· menus on bookmarks and folders, the
buttons on site and profile pages, and the footers of the feed manager, add
link, new folder, report and save dialogs. The search box now matches the
buttons on either side of it, which it never quite did.

Corners had the same problem, and it was most obvious in the feed: a strip of
rounded-rectangle buttons sitting directly on top of a strip of pills, which
read as two toolbars from two different apps. The rule was already there in the
shell bar - labelled controls are pills, icon-only squares are rounded - it just
wasn't written down anywhere, so half the app followed it by accident. Now it's
stated, and it holds: Mark all read, Manage feeds, Open original, Follow and the
buttons on site and profile pages are pills like the chips they sit beside, the
layout switch and the card action squares stay rounded like every other icon
button, and dialog buttons stay rounded to match the fields they submit.

The post editor's action bar had all of this at once: the visibility switch came
out 29px with a 10px corner, the Save button beside it 32px with a 9px one, and
"Allow comments" was a short label being centred against tall neighbours. The
same went for the rest of the writing side - My posts, the post page's top bar,
sign in, the friends and notifications rows, the import dialog, and the edit
bookmark and edit folder footers, where the delete button was 44px and the two
buttons that replace it when you arm it were 36, so the row changed height the
moment you pressed Delete.

Two things also came out of this. The favorites manager's remove button was
16px, which is a glyph rather than a target, and it is the only way to take a
favorite off the list - it's 22px now, 30 on touch; the × on a tag chip got the
same treatment. And the reading list still carried the styles for its old
per-tag filter chips, replaced when the filters folded into the dropdown; those
are gone.

The editor's own toolbars and Settings are not in this pass.

## v1.12.2 - The editor, in the dark and in markdown

**2026-08-05**

### The writing surfaces follow the theme

The block editor, the notes console and the comment composer set their own
light colours, on the theory that an editor is "paper" and should look the same
wherever it is embedded. In a dark app that meant a white slab in the middle of
the screen: the one surface you stare at for an hour was the one that never
turned the lights off.

Paper is a theme now. The values live in `styles/tokens.css` as a `--paper-*`
ramp with a set per theme, the way `--fav` and `--draft` already do it. It
stays its own ramp rather than folding into the page's `--surface`/`--text`
because a document surface needs finer gradations than chrome does - three
surface levels, five weights of text - and a little more contrast. Light is
unchanged, to the pixel: those are the values that were hardcoded.

### Pasting markdown

The editor has always understood markdown as you type - `## ` makes a heading,
`- ` makes a list. What it could not do was take a whole document at once, so
pasting anything written elsewhere (a note from another app, a chunk of a
README, an answer from a chatbot) dropped a wall of asterisks into the page and
left you to reformat it by hand.

It now converts on the way in: headings, both kinds of list, to-dos with their
checked state, quotes, fenced and indented code, rules, tables, and the inline
run of bold, italic, strike, code and links.

Two guards keep it out of the way. Prose pastes as prose - the trigger is a
construct unambiguous at the start of a line, or a paired marker, not a stray
asterisk or a hyphen. And a clipboard carrying real HTML is left to the
browser, since that is the better source; this is for the case where plain text
is all there is.

Anything it does not recognise survives as a paragraph with its text intact. A
paste never loses words.

### Markdown as you type, inline

Closing a pair of markers formats what is between them: `**bold**`, `*italic*`,
`_italic_`, `__bold__`, `~~struck~~`, `` `code` ``. The command menu has
advertised this all along - every inline entry lists its markdown in the hint -
and it simply was not wired up.

It costs one character comparison on every keystroke that is not a marker, and
a short regex list walk on the few that are, so it is not something you will
feel. `some_file_name` and `2 * 3 * 4` are left alone, and nothing fires inside
a code span or a code block, where the markers are the content.

There is no `***both***`: on an empty line `***` is already the horizontal rule
trigger, and a rule that works in one half of a paragraph and not the other is
worse than not having it. Pasted markdown still handles it.

### The formatting bar stays put

In the blog composer the page scrolls, and the formatting toolbar used to leave
with it - four paragraphs into a post there was no way to reach bold but the
keyboard. It now sticks under the action bar, which sticks under the shell bar.
The action bar publishes its own measured height rather than being assumed,
because it wraps to two rows on a narrow window.

### Heading levels in the selection bubble

The bar that appears when you select text carried a lone **H2** button, which
was an odd offer: of the editor's three heading levels, one was reachable there
and the other two were not. It is a picker now. It reports the level you are
on, and opens onto all three plus the way back to body text, each row set at
the size it produces.

## v1.12.1 - Saving a feed article shows up straight away

**2026-08-05**

Pressing **Save** on a feed card greys it out to say the article is dealt with.
Three separate things were standing between the press and the grey.

The card was waiting for the server. It only changed once the save had been
written and acknowledged, and if you picked a shelf from the caret menu it
waited on two round trips, not one. It commits locally now and reconciles
behind the scenes, which is what every other write in the reading list already
did. If the save turns out to have failed, the card comes back: full colour,
receipt gone, unread count restored, still in your feed.

The grey then cross-faded in over a quarter of a second. This is the receipt
for a button you just pressed, so it snaps.

And the card had a hover state that lifted it back to nearly full colour. The
pointer is on the card at the moment you press Save, because that is how Save
got pressed, so a saved article went straight into the lifted state and only
greyed properly once you moved the mouse away. It is gone. The controls keeping
their colour is what says the card is still live, and they say it whether or
not you are hovering.

The dialog is left alone. It holds the screen while it saves and stays open if
that fails, so it is already its own feedback, and by the time it is out of the
way the card behind it has changed.

## v1.12.0 - The reading list gets a room of its own

**2026-08-05**

### The reading list is a place you go into now

It used to be a section on the new tab that unfolded behind a chevron. Both
states were wrong. Collapsed, it was the word "Reading list" and a number, and
nothing about it said whether you were keeping up. Expanded, it was a wall of
cards between the bookmarks and the feed, and the only way past it was to
scroll.

The new tab carries a launcher instead. The count sits in a tile at a size you
can read across the room with its unit under it, beside the reading time, the
line that says whether to worry, and a short stack of covers showing what is
actually on the pile. A meter runs along the bottom edge.

It changes colour as the pile grows, walking Newt's own gradient backwards:
teal while the list is short, sky as it builds, violet past nine articles and a
brighter orchid past fifteen. So the state of your reading is something you
take in rather than something you go and check, and it never has to borrow the
colours of a warning to say so. A stack of things you chose to keep is not an
error.

Opening it gives you the whole thing: the pile, and every folder you have filed
into, in one rail across the top. That was the half a collapsible section could
never carry. The articles you kept were here and the folders you put them in
were on your profile, and nothing showed you both. Filters, the layout switch
and **Save article** sit in one strip that stays put while the cards scroll
under it.

On a phone it takes the whole screen, which is the right answer for the one
surface in the app you open in order to read.

The numbers on the launcher count the pile only. A folder is somewhere you put
something on purpose, and counting it back at you as unfinished business would
punish the tidying.

### Site pages draw themselves three ways

`/s/<domain>` had one shape: a column of rows. It now takes the same **List /
Cards / Magazine** switch the feed and the reading list have, remembered as its
own setting, because a river you skim and one publisher's back catalogue don't
want the same layout. Magazine gives the lead piece the width and turns
art-less articles into text cards; both lists on the page follow the one switch.

### Done with this?

The prompt you get back to after reading an article had a gold button and a red
one, both gradients, neither of which is a colour used anywhere else in Newt.
It read as a cookie banner sitting on the card. It is the same pair of pills the
rest of the app uses now: **Keep** filled in the accent, **Remove** bordered and
going red only on approach. It wraps onto a second line on a narrow card rather
than rendering the question as "Don…".

### Saved cards keep their buttons

Saving an article from the feed greys the card, which is right: it says the
thing is dealt with. But the fade was applied to the whole card, so the Save
pill, the comment bar and the dismiss button greyed out with it, and a working
control at half opacity with no colour looks exactly like a disabled one. The
article and its artwork fade; everything you can still press keeps its colour.

### Also

- The post-read prompt no longer gets swallowed on a same-tab return. It was
  consumed by a check that ran before the reading list had finished loading.

## v1.11.2 — Site pages, and calling things by their name

**2026-08-04**

### Site pages

Every publisher now has a page of its own at `/s/<domain>` — `newt.page/s/arstechnica.com`,
say. It gathers up everything this account holds from that one site: what its
feed has published, what you saved from it, whether you follow it, which
category it's filed under, whether it's bookmarked, and whether its feed is
currently broken.

The domain is the key because it's the only identifier a feed subscription, a
bookmark tile and a saved article all already carry — they share no id.

You get there by clicking the site name on a card. On a feed card the byline
used to go straight out to the site's front page, which was the one destination
the card already offered (the headline is the article, and the article is on the
site). It now answers the more useful question — what else has this lot
published, and what have I kept from them — with a **Visit site** button one
click away. Reading-list cards' source lines are links now too, and bookmark
tiles have a **Site page** entry in their menu.

If you don't follow the site, the page offers to start.

### Comment links on profiles went nowhere

Clicking a comment on a profile changed the address bar and left you looking at
the same page. The reader is an overlay the app shell owns, and nothing was
watching for a same-page navigation to `/a/<id>` — so the URL moved and nothing
opened. It now opens the article's thread and scrolls to the comment you
clicked, flashing it briefly so it's obvious which one that was. Shared links
carry the comment too (`/a/<id>?c=<comment>`).

### Reading-list nudge counts the pile

Half the rotating nudges above the reading list quoted only a duration — "about
40 minutes of saved reading" doesn't tell you whether that's one long read or
eight short ones. Every one of them names both now: "Your reading list has 5
articles which should be about 17 minutes."

### Naming

The browser tab said **Newt.ab**; it says **Newt - a new tab worth opening**.
The installed-app name is **Newt**. The sign-in card said "New Tab", the "back"
buttons on profiles and posts said "← New Tab", and the console's `version`
command answered `Newt.ab` — all of them are the product's actual name now. Two
places nobody looks also stopped saying it: the user-agent Newt sends when
fetching a feed, and the issuer in new authenticator-app enrolments (existing
enrolments keep the label your app already stored).

## v1.11.1 — Phones, and knowing what broke

**2026-08-05**

A maintenance release in two halves: making the app usable on a phone, and
making failures visible to whoever runs the instance.

### The phone zoom

Newt kept ending up slightly zoomed in on iOS, with the edges of the page cut
off and a sideways scroll that shouldn't have been there. The cause was Safari,
and it wasn't really a bug: WebKit zooms the page whenever you focus a form
field whose text is smaller than 16px, and it never zooms back out. Almost every
field in the app was under that line — search was 14px, sign-in 15px, the
comment title 13px. They're all 16px on touch devices now.

Pinch-zoom is untouched. The other way to stop Safari doing this is to disable
zooming for everybody, which is not a trade worth making.

### Search on a phone

Search was sharing the top bar with the logo and three buttons, which left it
about 130 pixels wide — narrower than most of the hints it rotates through. On
narrow screens it's now a magnifier that expands across the whole bar when
tapped, with a Cancel to put the rest back.

### Writing a comment on a phone

The visibility switch and the Cancel/Post buttons were on one row that didn't
fit, so the buttons were pushed off the right edge and what was left sat
underneath the floating notes button. The buttons now drop to their own line
below the switch, aligned left, at a size a thumb can hit — and matching each
other, which they previously didn't.

### A way out of the sign-in page

The sign-in card looked like a dialog but had no close. It has one now, and
Escape works. The card was also a flat 400px wide, which is wider than a phone —
it now fits the screen it's on.

### Errors are visible now

New **Errors** tab in the admin panel, in two parts:

- **Feed health.** A feed that stopped resolving used to be indistinguishable
  from one that hadn't published lately — it failed quietly and the articles
  just stopped. Failures are now recorded per feed, with what went wrong, how
  many checks in a row have failed, and when it last worked.
- **Recent errors.** Unhandled server errors, with the route, the response
  status, the account that hit it and the stack trace. There was no error
  handler at all before this, so these reached the browser as a bare 500 and
  were kept nowhere.

Entries are pruned after 30 days. This is a diagnostic log, not a record like
the audit trail. Ordinary 4xx responses aren't errors and aren't listed.

### Admin alerts

Admins are now notified in-app when someone registers, and when a feed has
failed three checks in a row. A feed that stays broken is repeated at most once
a day rather than every five minutes, and a feed that recovers and breaks again
is reported again.

### Chart values on hover

The admin charts carried native tooltips on the marks themselves, which meant
reading a value involved hitting a 4px dot or a 2px bar. Hovering anywhere over
a chart now shows the date and the value for that day, with a guide line to the
point being read. Works by touch too.

## v1.11.0 — Feeds grow up

**2026-08-04**

Feeds used to live *inside* bookmark folders. That meant the articles a site
published were only visible once you'd clicked into the right folder, and adding
or removing a feed meant knowing that it was hidden in that folder's edit dialog.
This release takes feeds out of the bookmarks entirely and gives them a home of
their own.

### One feed, not one per folder

The feed now shows everything you follow, newest first, whichever folder you
happen to be looking at — or none at all. Bookmarks and feeds are separate
things now: where a *link* is filed says nothing about how its publisher should
be sorted in a reader.

### Feed categories

Feeds can be grouped into categories of their own — "Tech", "Local news",
"Auto", whatever suits — and the feed can be narrowed to one of them. These are
not bookmark folders; they exist purely for reading, and a feed can be moved
between them without losing its name or its history.

Deleting a category never unfollows what was in it. Those feeds fall back to
**Uncategorised**, which is a normal place to keep things, not an error state.

### Manage feeds

A new **Manage feeds** dialog, reachable from the feed header — including when
the feed is empty, which is exactly when you need it.

- **Paste a site, not a feed URL.** Type `npr.org` and Newt finds the feed
  itself. If a site doesn't publish one, it says so ("No feed found at
  example.com") rather than silently saving a subscription that never produces
  an article.
- **Rename, re-point, re-file.** A feed that changes address is still the same
  subscription, and keeps the name you gave it.
- **Import from your bookmarks.** Bookmarked sites that publish a feed you're
  not following are offered in one list — tick the ones you want. Unfollow a
  feed and its site reappears there, so this is reversible in both directions.
- **Create and rename categories** without leaving the dialog.

### Suggested feeds for new accounts

New accounts get a one-time picker offering a curated set of publications across
Tech, News, Science and Culture, so a new reader isn't an empty one. Nothing is
followed unless you pick it, skipping is a single click, and it never asks twice.

### One filter control, on the feed and the reading list

The row of every tag in the list is gone. Category, site and topic are now a
single **Filters** menu, with whatever you've actually chosen shown as a chip you
can click to remove. **Unread** keeps its own button, since it carries a count
and is the one people reach for without thinking.

The reading list uses the same control, and gains a **site** filter it never had.
Topics there can still be starred as favourites — the star moved into the filter
menu alongside the topic it belongs to.

### Smaller things

- "Feed Articles" is now just **Feed**.
- **Mark all read** respects the category you're looking at, so clearing Tech
  doesn't quietly wipe the news you hadn't got to.
- Dismissing an article now dismisses it everywhere, rather than only in the
  folder you happened to be in.
- A feed with no title of its own falls back to its hostname instead of showing
  a blank byline.
- The folder edit dialog is now just name, colour and delete.
- Console: `refresh` re-fetches every feed you follow, and reports feeds rather
  than folders.
- Removed an unused RSS widget component and the endpoint that served it.

### Upgrading

The database migration runs automatically and preserves what you have:

- Every bookmark folder that actually held feeds becomes a feed category of the
  same name and colour. Folders with no feeds don't become empty categories.
- Following the same feed from two different folders now collapses to a single
  subscription — in one combined feed, two copies would deal every article
  twice. The older of the two is kept.
- Articles you'd dismissed stay dismissed. Where the same article had been
  dismissed in more than one folder, those records merge into one.

No configuration changes are needed.
