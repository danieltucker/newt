import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext, closestCenter,
  DragEndEvent, DragOverlay, DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import styles from './SiteSidebar.module.css';
import { FeedFolder, FeedSubscription } from '../types';
import { useDragSensors } from '../hooks/useDragSensors';
import {
  siteColor, siteFavicon, siteHost, siteHref, siteName, favoriteSites, sitesByFolder, reorderedPositions,
} from '../utils/site';

// The sites rail: favorites as tiles, then folders of sites.
//
// v2 replaced bookmarks with sites (the feeds you follow), and this replaced
// FolderSidebar. It keeps the bookmark sidebar's look on purpose (favicon tiles
// tinted from the site, folders as coloured dots), because that look is the
// "visual" in visual RSS reader. What changed is what's in it, and three
// behaviours (decision log, docs/v2-plan.md, 2026-12-04):
//
//   - Clicking a folder expands it in place. There is no other layout.
//   - Clicking a site opens the site itself. Its ··· menu holds everything else.
//   - A folder row is its dot and its name. The + and the expand chevron are
//     gone, because three controls were cutting the names off; the ··· floats
//     over the end of the row on hover instead, the way it does on a tile.

type OpenMode = 'same-tab' | 'new-tab';

export interface SiteActions {
  openMode: OpenMode;
  /** Called after a site link is followed, so a drawer can close behind it. */
  onOpened?: () => void;
  onEditSite: (s: FeedSubscription) => void;
  onUnfollowSite: (s: FeedSubscription) => void;
  onToggleFavorite: (s: FeedSubscription) => void;
  /** /s/<domain>: what the site has published and what you kept from it. */
  onOpenSitePage: (domain: string) => void;
}

interface Props extends SiteActions {
  folders: FeedFolder[];
  sites: FeedSubscription[];
  username: string;
  onNewFolder: () => void;
  onAddSite: () => void;
  onImportOpml: () => void;
  onEditFolder: (f: FeedFolder) => void;
  onDeleteFolder: (id: string) => void;
  /** A folder id, or 'none' for unfiled. */
  onMarkFolderRead: (id: string) => void;
  onReorderFolders: (reordered: FeedFolder[]) => void;
  onReorderSites: (rows: { id: string; position: number }[]) => void;
  /** Open this folder (the console's `folder <name>`). `at` makes a repeat ask count. */
  reveal?: { id: string; at: number } | null;
}

/**
 * dnd-kit's DragOverlay, portalled to the body.
 *
 * The overlay is `position: fixed`, and the rail's column carries a
 * backdrop-filter, which makes that column the containing block for anything
 * fixed inside it. Rendered in place, the card being dragged is positioned
 * against the rail rather than the viewport and hangs away from the cursor.
 * The portal is called from inside the DndContext subtree, so React context
 * still reaches the overlay.
 */
function PortalDragOverlay({ children }: { children: ReactNode }) {
  return createPortal(<DragOverlay>{children}</DragOverlay>, document.body);
}

function useOutsideClose(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, onClose]);
  return ref;
}

interface MenuItem { label: string; onSelect: () => void; danger?: boolean }

/**
 * The ··· and its dropdown. Every press stops at the menu: a click mustn't
 * toggle the folder or follow the link underneath, and a pointerdown mustn't
 * be read by the drag sensors as the start of a drag.
 */
function RowMenu({ label, items, triggerClass }: { label: string; items: MenuItem[]; triggerClass?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutsideClose(open, close);
  const stop = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); };
  return (
    <div className={styles.menuWrap} ref={ref} onPointerDown={e => e.stopPropagation()}>
      <button
        className={triggerClass ?? styles.menuTrigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => { stop(e); setOpen(v => !v); }}
      >
        ···
      </button>
      {open && (
        <div className={styles.dropdown} role="menu">
          {items.map(item => (
            <button
              key={item.label}
              role="menuitem"
              className={`${styles.dropdownItem} ${item.danger ? styles.dropdownItemDanger : ''}`}
              onClick={e => { stop(e); setOpen(false); item.onSelect(); }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function siteMenu(site: FeedSubscription, a: SiteActions): MenuItem[] {
  return [
    { label: site.favorite ? 'Unfavorite' : 'Favorite', onSelect: () => a.onToggleFavorite(site) },
    { label: 'Edit…', onSelect: () => a.onEditSite(site) },
    { label: 'Site page', onSelect: () => a.onOpenSitePage(siteHost(site)) },
    { label: 'Unfollow', onSelect: () => a.onUnfollowSite(site), danger: true },
  ];
}

const linkTarget = (mode: OpenMode) => (mode === 'new-tab' ? { target: '_blank', rel: 'noopener noreferrer' } : {});

/** The favicon, over a monogram in the site's colour for when there isn't one. */
function SiteIcon({ site, wrapClass, iconClass, monoClass }: {
  site: FeedSubscription; wrapClass: string; iconClass: string; monoClass: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={wrapClass}>
      <span className={monoClass} style={{ color: siteColor(site) }}>{siteName(site).charAt(0).toUpperCase()}</span>
      {!failed && <img className={iconClass} src={siteFavicon(site)} alt="" onError={() => setFailed(true)} />}
    </span>
  );
}

/** Unread articles, quiet. Nothing at zero; 99+ past that. */
function Count({ n, className }: { n?: number; className: string }) {
  if (!n) return null;
  return <span className={className} aria-label={`${n} unread`}>{n > 99 ? '99+' : n}</span>;
}

// ── Favorites ────────────────────────────────────────────────────────────────

function FavoriteTile({ site, actions }: { site: FeedSubscription; actions: SiteActions }) {
  return (
    <div className={styles.pinTileWrap}>
      <a
        href={siteHref(site)}
        className={styles.pinTile}
        // The site's colour for the whole tile; everything it tints reads off this.
        style={{ '--tile-tint': siteColor(site) } as React.CSSProperties}
        onClick={() => actions.onOpened?.()}
        {...linkTarget(actions.openMode)}
      >
        <SiteIcon site={site} wrapClass={styles.pinFaviconWrap} iconClass={styles.pinFavicon} monoClass={styles.pinMonogram} />
        <span className={styles.pinName}>{siteName(site)}</span>
        <Count n={site.unreadCount} className={styles.tileCount} />
      </a>
      <RowMenu label={`${siteName(site)} options`} items={siteMenu(site, actions)} triggerClass={styles.pinMenuTrigger} />
    </div>
  );
}

/**
 * The favorites, as tiles. Exported because the navigation rail renders them
 * itself, at the head of its sites group (see the `pinned` prop on ShellRail).
 *
 * Ordered by when each was favorited rather than draggable: a new favorite
 * joins the end, and the rest keep the places someone has learned.
 *
 * With no favorites it says how to make one rather than vanishing. After the
 * v2 migration that's everybody's starting point (every pinned bookmark was an
 * app launcher with no feed), and an empty space explains nothing.
 */
export function FavoritesGrid({ sites, actions }: { sites: FeedSubscription[]; actions: SiteActions }) {
  const favorites = favoriteSites(sites);
  if (sites.length === 0) return null;
  if (favorites.length === 0) {
    return (
      <p className={styles.favoritesHint}>
        Favorites show up here. Open a site's ··· menu and choose <strong>Favorite</strong>.
      </p>
    );
  }
  return (
    <div className={styles.pinSection}>
      <div className={styles.pinGrid}>
        {favorites.map(s => <FavoriteTile key={s.id} site={s} actions={actions} />)}
      </div>
    </div>
  );
}

// ── Sites inside a folder ────────────────────────────────────────────────────

function SiteRow({ site, actions }: { site: FeedSubscription; actions: SiteActions }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: site.id });
  return (
    <div
      ref={setNodeRef}
      className={`${styles.inlineRow} ${isDragging ? styles.inlineRowDragging : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <a
        href={siteHref(site)}
        className={styles.inlineLink}
        onClick={() => actions.onOpened?.()}
        {...linkTarget(actions.openMode)}
        {...attributes}
        {...listeners}
      >
        <SiteIcon site={site} wrapClass={styles.inlineFaviconWrap} iconClass={styles.inlineFavicon} monoClass={styles.inlineMonogram} />
        <span className={styles.inlineName}>{siteName(site)}</span>
        <Count n={site.unreadCount} className={styles.siteCount} />
      </a>
      <RowMenu label={`${siteName(site)} options`} items={siteMenu(site, actions)} />
    </div>
  );
}

// Its own drag context so sites reorder within their folder. Nested inside the
// folder list's context; the two never conflict because each sortable node
// carries only its own context's listeners. Moving a site to another folder is
// done from its Edit dialog.
function SiteList({ sites, actions, onReorder }: {
  sites: FeedSubscription[];
  actions: SiteActions;
  onReorder: (rows: { id: string; position: number }[]) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useDragSensors(8);

  function handleDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = sites.findIndex(s => s.id === active.id);
    const to = sites.findIndex(s => s.id === over.id);
    if (from < 0 || to < 0) return;
    onReorder(reorderedPositions(sites, arrayMove(sites, from, to)));
  }

  const dragged = activeId ? sites.find(s => s.id === activeId) : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={(e: DragStartEvent) => setActiveId(e.active.id as string)}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={sites.map(s => s.id)} strategy={verticalListSortingStrategy}>
        {sites.map(s => <SiteRow key={s.id} site={s} actions={actions} />)}
      </SortableContext>
      <PortalDragOverlay>
        {dragged ? (
          <div className={`${styles.inlineRow} ${styles.inlineDragOverlay}`}>
            <span className={styles.inlineLink}>
              <SiteIcon site={dragged} wrapClass={styles.inlineFaviconWrap} iconClass={styles.inlineFavicon} monoClass={styles.inlineMonogram} />
              <span className={styles.inlineName}>{siteName(dragged)}</span>
            </span>
          </div>
        ) : null}
      </PortalDragOverlay>
    </DndContext>
  );
}

// ── Folders ──────────────────────────────────────────────────────────────────

/** The row itself: dot, name, and a ··· that floats over the end on hover. */
function FolderRow({ id, name, color, expanded, onToggle, menu, sortable }: {
  id: string;
  name: string;
  color: string;
  expanded: boolean;
  onToggle: () => void;
  menu: MenuItem[];
  /** Absent for Unfiled, which isn't a real folder and can't be dragged. */
  sortable?: ReturnType<typeof useSortable>;
}) {
  return (
    <div
      ref={sortable?.setNodeRef}
      className={`${styles.folderItem} ${sortable?.isDragging ? styles.dragging : ''}`}
      style={{
        '--folder-color': color,
        transform: sortable ? CSS.Transform.toString(sortable.transform) : undefined,
        transition: sortable?.transition,
      } as React.CSSProperties}
      // dnd-kit's attributes first (they include a role and a tabIndex), then
      // ours, so the row is announced as an expandable button either way.
      {...(sortable ? { ...sortable.attributes, ...sortable.listeners } : {})}
      onClick={onToggle}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
    >
      {/* Colour only. A count on every folder row reads as a dashboard rather
          than a list of places; counts live on the sites inside. */}
      <span className={styles.folderDot} />
      <span className={styles.folderName}>{name}</span>
      <RowMenu label={`${name} options`} items={menu} />
    </div>
  );
}

function SortableFolderRow(props: Omit<Parameters<typeof FolderRow>[0], 'sortable'>) {
  const sortable = useSortable({ id: props.id });
  return <FolderRow {...props} sortable={sortable} />;
}

const UNFILED = 'none';

export default function SiteSidebar({
  folders, sites, username, reveal,
  onNewFolder, onAddSite, onImportOpml,
  onEditFolder, onDeleteFolder, onMarkFolderRead, onReorderFolders, onReorderSites,
  ...actions
}: Props) {
  // On a phone the rail is a cramped dropdown, so only one folder opens at a
  // time (accordion). Desktop lets several stay open.
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Which folders are open, remembered per person and per browser.
  const EXP_KEY = `siteFoldersExpanded_${username}`;
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(EXP_KEY);
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch { return new Set(); }
  });
  useEffect(() => {
    try { localStorage.setItem(EXP_KEY, JSON.stringify([...expanded])); } catch { /* private mode */ }
  }, [expanded, EXP_KEY]);

  const toggle = useCallback((id: string) => {
    setExpanded(prev => {
      const isOpen = prev.has(id);
      if (isMobile) return isOpen ? new Set() : new Set([id]);
      const next = new Set(prev);
      if (isOpen) next.delete(id); else next.add(id);
      return next;
    });
  }, [isMobile]);

  useEffect(() => {
    if (!reveal) return;
    setExpanded(prev => (isMobile ? new Set([reveal.id]) : new Set(prev).add(reveal.id)));
  }, [reveal?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  const [draggingFolder, setDraggingFolder] = useState<string | null>(null);
  const sensors = useDragSensors(8);

  function handleFolderDragEnd(e: DragEndEvent) {
    setDraggingFolder(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = folders.findIndex(f => f.id === active.id);
    const to = folders.findIndex(f => f.id === over.id);
    if (from < 0 || to < 0) return;
    onReorderFolders(arrayMove(folders, from, to));
  }

  const groups = sitesByFolder(sites);
  const unfiled = groups.get(null) ?? [];
  const dragged = draggingFolder ? folders.find(f => f.id === draggingFolder) : null;

  const renderSites = (id: string, list: FeedSubscription[]) => expanded.has(id) && (
    <div className={styles.inlineList}>
      {list.length === 0
        ? <div className={styles.inlineEmpty}>No sites in this folder yet</div>
        : <SiteList sites={list} actions={actions} onReorder={onReorderSites} />}
    </div>
  );

  // Nothing followed at all: the two ways to start, rather than an empty tree.
  if (sites.length === 0 && folders.length === 0) {
    return (
      <div className={styles.sidebar}>
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>Follow your first site</p>
          <p className={styles.emptyBody}>Paste a site's address and Newt finds its feed, or bring your list from another reader.</p>
          <button className={styles.newFolder} onClick={onAddSite}>+ Add a site</button>
          <button className={styles.newFolder} onClick={onImportOpml}>Import OPML</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.sidebar} ${styles.inline}`}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={(e: DragStartEvent) => setDraggingFolder(e.active.id as string)}
        onDragEnd={handleFolderDragEnd}
        onDragCancel={() => setDraggingFolder(null)}
      >
        <SortableContext items={folders.map(f => f.id)} strategy={verticalListSortingStrategy}>
          {folders.map(folder => (
            <div key={folder.id} className={styles.folderGroup}>
              <SortableFolderRow
                id={folder.id}
                name={folder.name}
                color={folder.color}
                expanded={expanded.has(folder.id)}
                onToggle={() => toggle(folder.id)}
                menu={[
                  { label: 'Mark as read', onSelect: () => onMarkFolderRead(folder.id) },
                  { label: 'Edit…', onSelect: () => onEditFolder(folder) },
                  { label: 'Delete', onSelect: () => onDeleteFolder(folder.id), danger: true },
                ]}
              />
              {renderSites(folder.id, groups.get(folder.id) ?? [])}
            </div>
          ))}
        </SortableContext>
        <PortalDragOverlay>
          {dragged ? (
            <div className={`${styles.folderItem} ${styles.dragOverlay}`} style={{ '--folder-color': dragged.color } as React.CSSProperties}>
              <span className={styles.folderDot} />
              <span className={styles.folderName}>{dragged.name}</span>
            </div>
          ) : null}
        </PortalDragOverlay>
      </DndContext>

      {/* Sites in no folder. Not a real folder, so it can't be dragged, renamed
          or deleted, and it only appears when something is in it. */}
      {unfiled.length > 0 && (
        <div className={styles.folderGroup}>
          <FolderRow
            id={UNFILED}
            name="Unfiled"
            color="var(--muted)"
            expanded={expanded.has(UNFILED)}
            onToggle={() => toggle(UNFILED)}
            menu={[{ label: 'Mark as read', onSelect: () => onMarkFolderRead(UNFILED) }]}
          />
          {renderSites(UNFILED, unfiled)}
        </div>
      )}

      <div className={styles.sidebarFooter}>
        <button className={styles.newFolder} onClick={onAddSite}>+ Add a site</button>
        <button className={styles.newFolder} onClick={onNewFolder}>+ New folder</button>
        <button className={styles.footerLink} onClick={onImportOpml}>Import from another reader (OPML)</button>
      </div>
    </div>
  );
}
