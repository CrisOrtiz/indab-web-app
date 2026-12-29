import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SeasonService } from './core/season/season.service';
import { Footer } from './shared/layout/footer';
import { Header } from './shared/layout/header';
import { AppLoader } from './shared/loader/loader';
import { SeasonCelebration } from './shared/season/season-celebration';
import { InstallHelp } from './shared/pwa/install-help';
import { UpdateBanner } from './shared/pwa/update-banner';
import { TradeReturn } from './shared/trade-return/trade-return';

@Component({
  imports: [
    RouterOutlet,
    Header,
    Footer,
    AppLoader,
    UpdateBanner,
    InstallHelp,
    TradeReturn,
    SeasonCelebration,
  ],
  selector: 'app-root',
  templateUrl: './app.html',
  // The footer stays at the bottom of the window on short pages.
  styles: ':host { display: flex; flex-direction: column; min-height: 100vh; } main { flex: 1; }',
})
export class App {
  constructor() {
    // Starts the seasonal theme (it marks <html> with data-season while one is on).
    inject(SeasonService);
  }
}
