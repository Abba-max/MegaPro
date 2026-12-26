import { Component, ElementRef, ViewChild, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule, MessageCircle, X, Send, MapPin, ArrowRight, Sparkles } from 'lucide-angular';
import { EstateService, RecommendedEstate } from '../../services/estate.service';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  recommendations?: RecommendedEstate[];
}

@Component({
  selector: 'app-assistant-chat',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './assistant-chat.component.html',
  styleUrl: './assistant-chat.component.css'
})
export class AssistantChatComponent {
  readonly ChatIcon = MessageCircle;
  readonly CloseIcon = X;
  readonly SendIcon = Send;
  readonly PinIcon = MapPin;
  readonly ArrowIcon = ArrowRight;
  readonly SparkIcon = Sparkles;

  @ViewChild('chatBody') chatBody?: ElementRef<HTMLElement>;

  isOpen = signal(false);
  isSending = signal(false);
  inputText = '';
  interactionId: string | null = null;

  readonly quickPrompts = [
    'Que me recommandes-tu ?',
    'Comment réserver ?',
    'Meilleures cités libres',
    'Chambre avec Wi-Fi & forage',
  ];

  messages = signal<ChatTurn[]>([
    {
      role: 'assistant',
      text: 'Bonjour ! Je suis l’assistant Eyang Estate. Posez-moi une question ou décrivez vos préférences (budget, Wi-Fi, studio...) pour trouver votre logement.'
    }
  ]);

  constructor(
    private estateService: EstateService,
    private router: Router
  ) {}

  toggle(): void {
    this.isOpen.update(v => !v);
  }

  sendQuick(prompt: string): void {
    this.inputText = prompt;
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
    this.estateService.askChatbot({
      message: msg,
      session_key: sessionKey,
      previous_interaction_id: this.interactionId,
      history,
    }).subscribe({
      next: (res) => {
        this.isSending.set(false);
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
        this.messages.update(list => [
          ...list,
          {
            role: 'assistant',
            text: 'Désolé, une erreur est survenue. Veuillez réessayer dans un instant.'
          }
        ]);
        this.scrollToBottom();
      }
    });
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
