import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { canonicalUrl } from './app/core/seo/canonical-host';

// The firebaseapp.com alias moves to web.app before the app starts (see canonicalUrl).
const canonical = canonicalUrl(location);
if (canonical) {
  location.replace(canonical);
} else {
  bootstrapApplication(App, appConfig).catch((err) => console.error(err));
}
