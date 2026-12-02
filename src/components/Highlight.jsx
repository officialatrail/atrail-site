import React from 'react';

// Formerly drew a green underline under one phrase of each headline. Removed site-wide
// (it read as a template effect); kept as a plain wrapper so existing headings don't change.
export default function Highlight({ children }) {
  return <>{children}</>;
}
