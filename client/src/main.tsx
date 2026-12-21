import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/noteEmbed.css';
import './styles/noteColor.css';
import App from './App';
import { applyAppearance, readCachedAppearance } from './utils/appearance';

// Before the first render, from the copy the last session left: see
// utils/appearance for why the account's own copy is too late for this.
applyAppearance(document.documentElement, readCachedAppearance(localStorage));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
