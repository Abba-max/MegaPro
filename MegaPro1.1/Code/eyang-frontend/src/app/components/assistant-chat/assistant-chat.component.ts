import { Component, ElementRef, ViewChild, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LucideAngularModule, MessageCircle, X, Send, Square, MapPin, ArrowRight, Sparkles } from 'lucide-angular';
import { Subscription, timeout } from 'rxjs';
import { EstateService, RecommendedEstate } from '../../services/estate.service';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  recommendations?: RecommendedEstate[];
}

@Component({
  selector: 'app-assistant-chat',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, TranslateModule],
  templateUrl: './assistant-chat.component.html',
  styleUrl: './assistant-chat.component.css'
})
export class AssistantChatComponent {
  readonly ChatIcon = MessageCircle;
  readonly CloseIcon = X;
  readonly SendIcon = Send;
  readonly StopIcon = Square;
  readonly PinIcon = MapPin;
  readonly ArrowIcon = ArrowRight;
  readonly SparkIcon = Sparkles;

  @ViewChild('chatBody') chatBody?: ElementRef<HTMLElement>;

  isOpen = signal(false);
  isSending = signal(false);
  inputText = '';
  interactionId: string | null = null;
  private activeSub: Subscription | null = null;

  readonly quickPrompts = ['chat.p1', 'chat.p2', 'chat.p3', 'chat.p4'];

  messages = signal<ChatTurn[]>([]);

  constructor(
    private estateService: EstateService,
    private router: Router,
    private translate: TranslateService
  ) {
    this.messages.set([{ role: 'assistant', text: this.translate.instant('chat.welcome') || 'Bonjour !' }]);
    this.translate.onLangChange.subscribe(() => {
      const cur = this.messages();
      if (cur.length === 1 && cur[0].role === 'assistant') {
        this.messages.set([{ role: 'assistant', text: this.translate.instant('chat.welcome') }]);
      }
    });
  }

  toggle(): void {
    this.isOpen.update(v => !v);
  }

  sendQuick(promptKey: string): void {
    this.inputText = this.translate.instant(promptKey);
    this.send();
  }

  send(): void {
    const msg = this.inputText.trim();
    if (!msg || this.isSending()) return;

    this.inputText = '';
    this.messages.update(list => [...list, { role: 'user', text: msg }]);
    this.isSending.set(true);

    const sessionKey = localStorage.getItem('eyang_session_key') || undefined;
    const history = this.messages().slice(-6).map(m => ({ role: m.role, text: m.text }));
    this.activeSub?.unsubscribe();
    this.activeSub = this.estateService.askChatbot({
      message: msg,
      session_key: sessionKey,
      previous_interaction_id: this.interactionId,
      history,
    }).pipe(timeout(15000)).subscribe({
      next: (res) => {
        this.isSending.set(false);
        this.activeSub = null;
        if (res.interaction_id) {
          this.interactionId = res.interaction_id;
        }
        this.messages.update(list => [
          ...list,
          {
            role: 'assistant',
            text: res.reply,
            recommendations: res.recommendations || [],
          }
        ]);
        this.scrollToBottom();
      },
      error: () => {
        this.isSending.set(false);
        this.activeSub = null;
        this.messages.update(list => [
          ...list,
          {
            role: 'assistant',
            text: this.translate.instant('chat.error')
          }
        ]);
        this.scrollToBottom();
      }
    });
  }

  cancelRequest(): void {
    if (!this.isSending()) return;
    this.activeSub?.unsubscribe();
    this.activeSub = null;
    this.isSending.set(false);
    this.messages.update(list => [
      ...list,
      { role: 'assistant', text: this.translate.instant('chat.cancelled') }
    ]);
    this.scrollToBottom();
  }

  openEstate(id: number): void {
    this.isOpen.set(false);
    this.router.navigate(['/housing', id]);
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      const el = this.chatBody?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    }, 40);
  }
}
