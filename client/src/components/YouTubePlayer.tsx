import { useEffect, useRef } from 'react';
import { createYouTubePlayer, type YouTubeVideo } from '../utils/youtube';

/** The player on its own, for a page that is about one video. See utils/youtube. */
export default function YouTubePlayer({ video, title, className }: {
  video: YouTubeVideo;
  title: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { id, start, vertical } = video;
  useEffect(() => {
    ref.current?.replaceChildren(createYouTubePlayer({ id, start, vertical }, title));
  }, [id, start, vertical, title]);
  return <div ref={ref} className={className} />;
}
