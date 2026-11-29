import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { applyPrefsToDocument } from './lib/prefs.svelte';
import { requestPersistence } from './lib/platform/persist';

applyPrefsToDocument();
void requestPersistence();

const app = mount(App, { target: document.getElementById('app')! });
export default app;
