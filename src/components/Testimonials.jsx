import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Lock } from 'lucide-react';
import { getArticles, getPrompts, getTools } from '../lib/contentStore';
import { useAuth } from '../context/AuthContext';
import Highlight from './Highlight';
import { linkify } from '../lib/linkify';

const Testimonials = () => {
  const { isAuthenticated } = useAuth();
  const articles = getArticles();
  const prompts = getPrompts();
  const tools = getTools();

  const previews = [
    {
      type: 'Article',
      title: articles[0].title,
      description: articles[0].excerpt,
      href: `/articles/${articles[0].slug}`,
      locked: false,
    },
    {
      type: 'Prompt',
      title: prompts[0].title,
      description: prompts[0].description,
      href: '/prompts',
      locked: true,
    },
    {
      type: 'Tool',
      title: 'Atrail Sheets: Automation Toolkit',
      description: `${tools.length} automation tools including reconciliation, financial modelling, and AI in Sheets. Free to copy and use immediately.`,
      href: '/tools',
      locked: true,
    },
  ];

  return (
    <section id="library" className="py-24 bg-white dark:bg-zinc-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 mb-16"
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
        >
          <div>
            <h2 className="font-display text-4xl md:text-5xl font-bold text-zinc-900 dark:text-white mb-4">
              From the <Highlight>Library</Highlight>
            </h2>
            <p className="font-rubik text-xl text-zinc-600 dark:text-zinc-400 max-w-2xl">
              The latest article, prompt and tool from the community.
            </p>
          </div>
          <Link
            to="/articles"
            className="text-brand-700 dark:text-brand-400 font-semibold shrink-0 underline underline-offset-4 decoration-brand-300 hover:decoration-brand-600"
          >
            All articles
          </Link>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {previews.map((item, index) => {
            const gated = item.locked && !isAuthenticated;
            return (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6, delay: index * 0.1 }}
              >
                <Link
                  to={gated ? '/login' : item.href}
                  className="card-rich flex flex-col bg-white dark:bg-zinc-900 rounded-2xl p-8 h-full border border-zinc-200 dark:border-zinc-800"
                >
                  <span className="font-rubik text-sm font-semibold text-brand-700 dark:text-brand-400 mb-3">
                    {item.type}
                  </span>
                  <h3 className="font-rubik text-lg font-bold text-zinc-900 dark:text-white mb-3">
                    {item.title}
                  </h3>
                  <p className="font-rubik text-zinc-600 dark:text-zinc-400 leading-relaxed mb-5">
                    {gated ? item.description : linkify(item.description)}
                  </p>
                  <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                    {gated ? <><Lock size={13} /> Sign in to open</> : `Read the ${item.type.toLowerCase()}`}
                  </span>
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default Testimonials;
