import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import { Play, X } from 'lucide-react';
import SearchSortBar from '../components/SearchSortBar';
import { getVideos } from '../lib/contentStore';
import useDocumentHead from '../lib/useDocumentHead';
import Highlight from '../components/Highlight';

const SORT_OPTIONS = [
  { value: 'recent', label: 'Most Recent' },
  { value: 'az', label: 'A - Z' },
];

function VideoCard({ video, index, onOpen }) {
  const [preview, setPreview] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const timeoutRef = useRef(null);

  const handleEnter = () => {
    timeoutRef.current = setTimeout(() => setPreview(true), 250);
  };
  const handleLeave = () => {
    clearTimeout(timeoutRef.current);
    setPreview(false);
  };

  return (
    <motion.button
      onClick={() => onOpen(video.videoId)}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      hidden={unavailable}
      className="card-rich group text-left bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800"
    >
      <div className="relative aspect-video bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
        {preview ? (
          <iframe
            src={`https://www.youtube.com/embed/${video.videoId}?autoplay=1&mute=1&controls=0&loop=1&playlist=${video.videoId}&modestbranding=1&rel=0`}
            title={video.title}
            allow="autoplay; encrypted-media"
            className="absolute inset-0 w-full h-full pointer-events-none"
          />
        ) : (
          <img
            src={`https://img.youtube.com/vi/${video.videoId}/hqdefault.jpg`}
            alt={video.title}
            className="w-full h-full object-cover"
            // YouTube serves a 120px grey placeholder for private or deleted videos: hide those cards
            onLoad={(e) => { if (e.currentTarget.naturalWidth <= 120) setUnavailable(true); }}
          />
        )}
        {!preview && (
          <div className="absolute right-3 bottom-3 w-9 h-9 rounded-full bg-black/60 flex items-center justify-center">
            <Play className="w-4 h-4 text-white ml-0.5" fill="currentColor" />
          </div>
        )}
      </div>
      <div className="px-3 py-2.5">
        <h3 className="font-bold text-zinc-900 dark:text-white text-xs leading-snug line-clamp-1">{video.title}</h3>
      </div>
    </motion.button>
  );
}

export default function Videos() {
  useDocumentHead(
    'Videos & Walkthroughs | Atrail',
    'Screen recordings and walkthroughs from the Atrail YouTube channel: bank reconciliation, prepayment schedules, and Excel automation.'
  );
  const [active, setActive] = useState(null);
  const videos = getVideos();
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('recent');
  const filteredVideos = videos
    .filter((v) => {
      const q = search.toLowerCase();
      return v.title.toLowerCase().includes(q) || v.description.toLowerCase().includes(q);
    })
    .map((v, idx) => ({ v, idx }))
    .sort((a, b) => (sortBy === 'az' ? a.v.title.localeCompare(b.v.title) : a.idx - b.idx))
    .map(({ v }) => v);

  return (
    <div className="min-h-screen bg-white dark:bg-zinc-950 transition-colors duration-300">
      <main className="pt-32 pb-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            className="text-center mb-16"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8 }}
          >
            <h1 className="font-display text-4xl md:text-5xl font-bold text-zinc-900 dark:text-white mb-6">
              Videos <Highlight>& Walkthroughs</Highlight>
            </h1>
            <p className="font-rubik text-xl text-zinc-600 dark:text-zinc-400 max-w-2xl mx-auto">
              Screen recordings and walkthroughs from the Atrail YouTube channel.
            </p>
          </motion.div>

          <SearchSortBar
            search={search}
            onSearchChange={setSearch}
            placeholder="Search videos..."
            sortBy={sortBy}
            onSortChange={setSortBy}
            sortOptions={SORT_OPTIONS}
          />

          {filteredVideos.length === 0 && (
            <p className="text-center text-zinc-400 dark:text-zinc-500 mb-12">No videos match "{search}".</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-8">
            {filteredVideos.map((video, index) => (
              <VideoCard key={video.videoId + index} video={video} index={index} onOpen={setActive} />
            ))}
          </div>
        </div>
      </main>

      {active && (
        <motion.div
          className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          onClick={() => setActive(null)}
        >
          <motion.div
            className="relative w-full max-w-3xl aspect-video"
            initial={{ scale: 0.9 }}
            animate={{ scale: 1 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setActive(null)}
              className="absolute -top-10 right-0 text-white hover:text-brand-400"
              aria-label="Close"
            >
              <X size={24} />
            </button>
            <iframe
              className="w-full h-full rounded-xl"
              src={`https://www.youtube.com/embed/${active}?autoplay=1`}
              title="Atrail video"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </motion.div>
        </motion.div>
      )}

    </div>
  );
}
