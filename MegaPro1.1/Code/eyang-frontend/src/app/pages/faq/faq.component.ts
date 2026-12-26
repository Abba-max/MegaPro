import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LucideAngularModule, MessageSquare, ArrowRight } from 'lucide-angular';
import { HeaderComponent } from '../../components/header/header.component';

@Component({
  selector: 'app-faq',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, LucideAngularModule, HeaderComponent],
  templateUrl: './faq.component.html',
  styleUrl: './faq.component.css'
})
export class FaqComponent implements OnInit {
  readonly MessageIcon = MessageSquare;
  readonly ArrowIcon = ArrowRight;

  faqs: { question: string; answer: string; open: boolean }[] = [];

  constructor(private translate: TranslateService) {}

  ngOnInit(): void {
    this.buildFaqs();
    this.translate.onLangChange.subscribe(() => this.buildFaqs());
  }

  buildFaqs(): void {
    const keys = [1, 2, 3, 4, 5, 6];
    this.faqs = keys.map(i => ({
      question: this.translate.instant(`faq.q${i}`),
      answer: this.translate.instant(`faq.a${i}`),
      open: i === 1,
    }));
  }

  toggleFaq(index: number): void {
    this.faqs[index].open = !this.faqs[index].open;
  }
}
