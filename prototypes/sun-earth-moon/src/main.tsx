import { createRoot } from 'react-dom/client'
import './tokens.css'
import './styles.css'
import App from './App.tsx'

// No StrictMode: its double-mount makes drei's <Html> labels unmount their roots mid-render (React 19 + drei 10).
createRoot(document.getElementById('root')!).render(<App />)
