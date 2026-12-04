import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
try { if (new URLSearchParams(location.search).has('preview')) sessionStorage.setItem('bh-preview', '1'); } catch { /* ignore */ }
createRoot(document.getElementById('root')!).render(<App />);
