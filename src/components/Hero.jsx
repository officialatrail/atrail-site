import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const stack = [
  { name: 'n8n', img: `${import.meta.env.BASE_URL}images/n8n-mark.png` },
  { name: 'Zapier', img: 'https://cdn.simpleicons.org/zapier' },
  { name: 'Claude', img: 'https://cdn.simpleicons.org/claude' },
  { name: 'Excel', img: `${import.meta.env.BASE_URL}images/excel-logo-new.svg` },
  { name: 'Google Sheets', img: `${import.meta.env.BASE_URL}images/gsheets-logo.svg` },
  { name: 'Airtable', img: 'https://cdn.simpleicons.org/airtable' },
];

const Hero = () => {
  const { isAuthenticated } = useAuth();

  return (
    <section className="bg-white dark:bg-zinc-950 border-b border-zinc-100 dark:border-zinc-900">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-40 pb-20 text-center">
        <h1 className="font-display text-4xl md:text-6xl lg:text-7xl text-zinc-900 dark:text-white mb-6 leading-[1.05]">
          Automate your
          <br />
          finance workflow
        </h1>

        <p className="font-rubik text-lg md:text-xl text-zinc-600 dark:text-zinc-400 mb-10 max-w-2xl mx-auto leading-relaxed">
          Articles, free tools, files and AI prompts for bank reconciliation, financial modelling
          and bookkeeping, from people who do the work.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-16">
          <Link
            to={isAuthenticated ? '/tools' : '/login'}
            className="bg-brand-600 text-white px-7 py-3.5 rounded-full font-semibold text-base hover:bg-brand-700 transition-colors"
          >
            {isAuthenticated ? 'Open the tools' : 'Join free'}
          </Link>
          <Link
            to="/articles"
            className="px-7 py-3.5 rounded-full font-semibold text-base text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 hover:border-brand-500 hover:text-brand-700 dark:hover:text-brand-400 transition-colors"
          >
            Read the articles
          </Link>
        </div>

        <p className="font-rubik text-sm text-zinc-500 mb-6">Works with the tools you already use</p>
        <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
          {stack.map((item) => (
            <li key={item.name} className="flex items-center gap-2.5">
              <img src={item.img} alt="" className="w-7 h-7 object-contain" />
              <span className="font-rubik text-[0.95rem] font-medium text-zinc-700 dark:text-zinc-300">{item.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default Hero;
