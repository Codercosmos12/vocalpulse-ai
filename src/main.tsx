import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installApiFetchInterceptor} from './utils/apiClient';

installApiFetchInterceptor();

createRoot(document.getElementById('root')!).render(<App />);
