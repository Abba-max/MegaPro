import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LucideAngularModule, Lock, Eye } from 'lucide-angular';

@Component({
  selector: 'app-privacy',
  standalone: true,
  imports: [CommonModule, TranslateModule, LucideAngularModule],
  template: `
    <main class="legal-page fade-in">
      <div class="legal-inner">
        <div class="legal-split">
          <!-- Left Column: Title + Sticky Summary Nav -->
          <aside class="legal-aside">
            <div class="legal-intro">
              <h1 class="legal-title">{{ 'privacy.title' | translate }}</h1>
              <p class="legal-updated">{{ 'privacy.last_updated' | translate }}</p>
            </div>

            <nav class="nav-card" aria-label="Summary">
              <h3>{{ 'privacy.summary_title' | translate }}</h3>
              <ul>
                <li><a (click)="scrollTo('collection')">{{ 'privacy.nav.collection' | translate }}</a></li>
                <li><a (click)="scrollTo('usage')">{{ 'privacy.nav.usage' | translate }}</a></li>
                <li><a (click)="scrollTo('protection')">{{ 'privacy.nav.protection' | translate }}</a></li>
                <li><a (click)="scrollTo('rights')">{{ 'privacy.nav.rights' | translate }}</a></li>
              </ul>
            </nav>
          </aside>

          <!-- Right Column: Document Content -->
          <article class="legal-content">
            <section id="collection">
              <h2>{{ 'privacy.sections.collection.title' | translate }}</h2>
              <p>{{ 'privacy.sections.collection.text' | translate }}</p>
              <ul class="bullet-list">
                <li>{{ 'privacy.sections.collection.item1' | translate }}</li>
                <li>{{ 'privacy.sections.collection.item2' | translate }}</li>
                <li>{{ 'privacy.sections.collection.item3' | translate }}</li>
              </ul>
            </section>

            <section id="usage">
              <h2>{{ 'privacy.sections.usage.title' | translate }}</h2>
              <p>{{ 'privacy.sections.usage.text' | translate }}</p>
              <div class="feature-grid">
                <div class="feat-card">
                  <lucide-icon [img]="LockIcon" class="feat-ico"></lucide-icon>
                  <h4>{{ 'privacy.sections.usage.feat1_title' | translate }}</h4>
                  <p>{{ 'privacy.sections.usage.feat1_text' | translate }}</p>
                </div>
                <div class="feat-card">
                  <lucide-icon [img]="EyeIcon" class="feat-ico"></lucide-icon>
                  <h4>{{ 'privacy.sections.usage.feat2_title' | translate }}</h4>
                  <p>{{ 'privacy.sections.usage.feat2_text' | translate }}</p>
                </div>
              </div>
            </section>

            <section id="protection">
              <h2>{{ 'privacy.sections.protection.title' | translate }}</h2>
              <p>{{ 'privacy.sections.protection.text' | translate }}</p>
            </section>

            <section id="rights">
              <h2>{{ 'privacy.sections.rights.title' | translate }}</h2>
              <p>{{ 'privacy.sections.rights.text' | translate }}</p>
            </section>
          </article>
        </div>
      </div>
    </main>
  `,
  styles: [`
    .legal-page {
      background: var(--bg-main);
      min-height: calc(100vh - 64px);
      padding: 40px 24px 80px;
    }
    .legal-inner {
      max-width: 1100px;
      margin: 0 auto;
    }
    .legal-split {
      display: grid;
      grid-template-columns: 300px 1fr;
      gap: 44px;
      align-items: start;
    }
    .legal-aside {
      position: sticky;
      top: 96px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .legal-title {
      font-size: 30px;
      font-weight: 800;
      color: var(--heading);
      letter-spacing: -0.02em;
      margin: 0 0 8px;
      line-height: 1.2;
    }
    .legal-updated {
      font-size: 13.5px;
      color: var(--text-soft);
      margin: 0;
    }
    .nav-card {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
    }
    .nav-card h3 {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--heading);
      margin: 0 0 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .nav-card ul {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .nav-card a {
      display: block;
      color: var(--text-main);
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: color 0.2s;
    }
    .nav-card a:hover {
      color: #F07C10;
    }
    .legal-content {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 32px;
    }
    section {
      padding-bottom: 28px;
      margin-bottom: 28px;
      border-bottom: 1px solid var(--border);
    }
    section:last-child {
      padding-bottom: 0;
      margin-bottom: 0;
      border-bottom: none;
    }
    section h2 {
      font-size: 20px;
      font-weight: 700;
      color: var(--heading);
      margin: 0 0 12px;
    }
    section p {
      color: var(--text-muted);
      font-size: 15px;
      line-height: 1.7;
      margin: 0 0 12px;
    }
    section p:last-child {
      margin-bottom: 0;
    }
    .bullet-list {
      margin: 10px 0 0;
      padding-left: 20px;
      color: var(--text-muted);
      font-size: 14.5px;
      line-height: 1.7;
    }
    .bullet-list li {
      margin-bottom: 6px;
    }
    .feature-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-top: 14px;
    }
    .feat-card {
      padding: 18px;
      background: var(--bg-main);
      border: 1px solid var(--border);
      border-radius: 12px;
    }
    .feat-ico {
      color: #F07C10;
      margin-bottom: 10px;
      width: 22px;
      height: 22px;
    }
    .feat-card h4 {
      margin: 0 0 6px;
      font-size: 15px;
      font-weight: 700;
      color: var(--heading);
    }
    .feat-card p {
      font-size: 13.5px;
      line-height: 1.55;
      margin: 0;
    }
    @media (max-width: 860px) {
      .legal-split {
        grid-template-columns: 1fr;
        gap: 24px;
      }
      .legal-aside {
        position: static;
      }
      .legal-content {
        padding: 22px;
      }
      .feature-grid {
        grid-template-columns: 1fr;
      }
    }
  `]
})
export class PrivacyComponent {
  readonly LockIcon = Lock;
  readonly EyeIcon = Eye;

  scrollTo(id: string) {
    const el = document.getElementById(id);
    if (el) {
      const offset = 100;
      const bodyRect = document.body.getBoundingClientRect().top;
      const elementRect = el.getBoundingClientRect().top;
      const offsetPosition = elementRect - bodyRect - offset;
      window.scrollTo({ top: offsetPosition, behavior: 'smooth' });
    }
  }
}
