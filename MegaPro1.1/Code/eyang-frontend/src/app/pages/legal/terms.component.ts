import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LucideAngularModule, CheckCircle, AlertTriangle } from 'lucide-angular';

@Component({
  selector: 'app-terms',
  standalone: true,
  imports: [CommonModule, TranslateModule, LucideAngularModule],
  template: `
    <main class="legal-page fade-in">
      <div class="legal-inner">
        <div class="legal-split">
          <!-- Left Column: Title + Sticky Summary Nav -->
          <aside class="legal-aside">
            <div class="legal-intro">
              <h1 class="legal-title">{{ 'terms.title' | translate }}</h1>
              <p class="legal-updated">{{ 'terms.last_updated' | translate }}</p>
            </div>

            <nav class="nav-card" aria-label="Summary">
              <h3>{{ 'terms.summary_title' | translate }}</h3>
              <ul>
                <li><a (click)="scrollTo('acceptance')">{{ 'terms.nav.acceptance' | translate }}</a></li>
                <li><a (click)="scrollTo('use')">{{ 'terms.nav.use' | translate }}</a></li>
                <li><a (click)="scrollTo('liability')">{{ 'terms.nav.liability' | translate }}</a></li>
                <li><a (click)="scrollTo('termination')">{{ 'terms.nav.termination' | translate }}</a></li>
              </ul>
            </nav>
          </aside>

          <!-- Right Column: Document Content -->
          <article class="legal-content">
            <section id="acceptance">
              <h2>{{ 'terms.sections.acceptance.title' | translate }}</h2>
              <p>{{ 'terms.sections.acceptance.text' | translate }}</p>
              <div class="alert-box">
                <lucide-icon [img]="AlertIcon" class="alert-ico"></lucide-icon>
                <p>{{ 'terms.sections.acceptance.alert' | translate }}</p>
              </div>
            </section>

            <section id="use">
              <h2>{{ 'terms.sections.use.title' | translate }}</h2>
              <p>{{ 'terms.sections.use.text' | translate }}</p>
              <ul class="check-list">
                <li>
                  <lucide-icon [img]="CheckIcon" class="check-ico"></lucide-icon>
                  <span>{{ 'terms.sections.use.item1' | translate }}</span>
                </li>
                <li>
                  <lucide-icon [img]="CheckIcon" class="check-ico"></lucide-icon>
                  <span>{{ 'terms.sections.use.item2' | translate }}</span>
                </li>
                <li>
                  <lucide-icon [img]="CheckIcon" class="check-ico"></lucide-icon>
                  <span>{{ 'terms.sections.use.item3' | translate }}</span>
                </li>
              </ul>
            </section>

            <section id="liability">
              <h2>{{ 'terms.sections.liability.title' | translate }}</h2>
              <p>{{ 'terms.sections.liability.text' | translate }}</p>
            </section>

            <section id="termination">
              <h2>{{ 'terms.sections.termination.title' | translate }}</h2>
              <p>{{ 'terms.sections.termination.text' | translate }}</p>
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
    .alert-box {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 14px 16px;
      background: var(--bg-elevated);
      border-left: 4px solid #F07C10;
      border-radius: 10px;
      margin-top: 12px;
    }
    .alert-ico {
      color: #F07C10;
      flex-shrink: 0;
      width: 20px;
      height: 20px;
      margin-top: 2px;
    }
    .alert-box p {
      margin: 0;
      font-size: 14px;
      color: var(--text-main);
    }
    .check-list {
      list-style: none;
      padding: 0;
      margin: 12px 0 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .check-list li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      color: var(--text-muted);
      font-size: 14.5px;
      line-height: 1.6;
    }
    .check-ico {
      color: #10B981;
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      margin-top: 3px;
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
    }
  `]
})
export class TermsComponent {
  readonly AlertIcon = AlertTriangle;
  readonly CheckIcon = CheckCircle;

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
