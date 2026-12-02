import React from 'react';
import { getStats } from '../lib/contentStore';

const Stats = () => {
  const stats = getStats();

  return (
    <section className="py-16 bg-brand-700">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-10 text-center">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dd className="font-display text-5xl sm:text-6xl text-white mb-2 tabular-nums">
                {Number(stat.value).toLocaleString()}{stat.suffix}
              </dd>
              <dt className="font-rubik text-base text-brand-100">{stat.label}</dt>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
};

export default Stats;
