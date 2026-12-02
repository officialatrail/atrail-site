import React from 'react';
import { motion } from 'framer-motion';
import { getPillars } from '../lib/contentStore';
import { iconRegistry } from '../lib/iconRegistry';
import RotatingImage from './RotatingImage';
import Highlight from './Highlight';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.15 } }
};

const itemVariants = {
  hidden: { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: "easeOut" } }
};

const Features = () => {
  // The n8n picture used to be loaded from tevpro.com, which has since deleted it; a saved copy
  // is hosted here instead (also fixes copies of the old link stored in the admin content).
  const pillars = getPillars().map((p) =>
    p.image && p.image.includes('tevpro.com/wp-content/uploads/2025/07/n8n-workflow')
      ? { ...p, image: '/images/n8n-workflow.png' }
      : p
  );
  const [broken, setBroken] = React.useState({});

  return (
    <section id="pillars" className="py-24 bg-white dark:bg-zinc-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          className="text-center mb-16"
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
        >
          <h2 className="font-display text-4xl md:text-5xl font-bold text-zinc-900 dark:text-white mb-6">
            Real <Highlight>Automation and Workflows</Highlight>
          </h2>
          <p className="font-rubik text-xl text-zinc-600 dark:text-zinc-400 max-w-3xl mx-auto">
            Automation and AI workflows you can implement.
          </p>
        </motion.div>

        <motion.div
          className="grid grid-cols-1 md:grid-cols-2 gap-8"
          variants={containerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true }}
        >
          {pillars.map((pillar) => {
            const Icon = iconRegistry[pillar.icon];
            return (
              <motion.div
                key={pillar.title}
                className="card-rich relative bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800"
                variants={itemVariants}
              >
                <div className="relative aspect-[16/9] overflow-hidden">
                  {pillar.images ? (
                    <RotatingImage images={pillar.images} alt={pillar.title} className="w-full h-full" />
                  ) : pillar.image && !broken[pillar.title] ? (
                    <img
                      src={pillar.image}
                      alt={pillar.title}
                      className="w-full h-full object-cover"
                      onError={() => setBroken((b) => ({ ...b, [pillar.title]: true }))}
                    />
                  ) : (
                    <div className="w-full h-full bg-brand-50 dark:bg-brand-900/40 flex items-center justify-center">
                      {Icon && <Icon className="w-12 h-12 text-brand-600 dark:text-brand-400" />}
                    </div>
                  )}
                </div>

                <div className="p-7">
                  <h3 className="text-xl font-bold text-zinc-900 dark:text-white mb-2">
                    {pillar.title}
                  </h3>
                  <p className="font-rubik text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
};

export default Features;
