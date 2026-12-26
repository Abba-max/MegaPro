import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { LucideAngularModule, MessageSquare, ArrowRight, Search, BookOpen } from 'lucide-angular';
import { HeaderComponent } from '../../components/header/header.component';

interface FaqItem {
  qKey: string;
  aKey: string;
  open: boolean;
}

@Component({
  selector: 'app-faq',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, LucideAngularModule, HeaderComponent],
  templateUrl: './faq.component.html',
  styleUrls: ['./faq.component.css']
})
export class FaqComponent {
  readonly MessageSquare = MessageSquare;
  readonly ArrowRight = ArrowRight;
  readonly Search = Search;
  readonly BookOpen = BookOpen;

  searchQuery = '';
  termKeys = [1, 2, 3, 4];

  faqs: FaqItem[] = [
    { qKey: 'faq.q1', aKey: 'faq.a1', open: true },
    { qKey: 'faq.q2', aKey: 'faq.a2', open: false },
    { qKey: 'faq.q3', aKey: 'faq.a3', open: false },
    { qKey: 'faq.q4', aKey: 'faq.a4', open: false },
    { qKey: 'faq.q5', aKey: 'faq.a5', open: false },
    { qKey: 'faq.q6', aKey: 'faq.a6', open: false },
  ];

  get filteredFaqs(): FaqItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.faqs;
    return this.faqs;
  }

  toggleFaq(item: FaqItem) {
    item.open = !item.open;
  }
}
