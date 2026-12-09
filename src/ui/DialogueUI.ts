import * as THREE from 'three';
import { portraitUrl } from '../config/v06Config';
import type { BubbleEntry, DialogueChoice, DialoguePage, NPCId } from '../npc/NPCTypes';

type ChoiceHandler = (action: string | undefined, payload: string | undefined) => void;

/**
 * Ghibli storybook dialogue card + a DOM projection layer for NPC bubbles.
 * The DOM nodes are created once and reused; only text and transforms change.
 */
export class DialogueUI {
  readonly root: HTMLElement;
  private bubbleLayer: HTMLElement;
  private card: HTMLElement;
  private portrait: HTMLElement;
  private portraitImg: HTMLImageElement;
  private nameEl: HTMLElement;
  private textEl: HTMLElement;
  private choicesEl: HTMLElement;
  private typeHint: HTMLElement;
  private pages: DialoguePage[] = [];
  private pageIndex = 0;
  private shown = 0;
  private typing = false;
  private openState = false;
  private choiceHandler: ChoiceHandler | null = null;
  private closeHandler: (() => void) | null = null;
  private onType: (() => void) | null = null;
  private bubbles = new Map<string, HTMLElement>();
  private tmp = new THREE.Vector3();
  private activeIds = new Set<string>();
  private portraitToken = 0;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'dialogue-root';
    this.root.innerHTML = `
      <div class="world-bubble-layer"></div>
      <div class="storybook-card">
        <div class="storybook-portrait" aria-hidden="true">
          <img class="portrait-img" alt="" decoding="async" loading="eager" />
        </div>
        <div class="storybook-line"></div>
        <div class="storybook-name"><span class="npc-name">小葵</span><span class="npc-role">花海磨坊姑娘</span></div>
        <p class="storybook-text"></p>
        <div class="storybook-choices"></div>
        <span class="storybook-type-hint">点击文字可加速</span>
      </div>
    `;
    this.bubbleLayer = this.root.querySelector('.world-bubble-layer') as HTMLElement;
    this.card = this.root.querySelector('.storybook-card') as HTMLElement;
    this.portrait = this.root.querySelector('.storybook-portrait') as HTMLElement;
    this.portraitImg = this.root.querySelector('.portrait-img') as HTMLImageElement;
    this.nameEl = this.root.querySelector('.npc-name') as HTMLElement;
    this.textEl = this.root.querySelector('.storybook-text') as HTMLElement;
    this.choicesEl = this.root.querySelector('.storybook-choices') as HTMLElement;
    this.typeHint = this.root.querySelector('.storybook-type-hint') as HTMLElement;
    this.card.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).tagName === 'BUTTON') return;
      if (this.typing) this.finishTyping();
    });
    document.getElementById('ui-root')?.appendChild(this.root);
  }

  setTypeSound(callback: () => void): void {
    this.onType = callback;
  }

  setCloseHandler(callback: () => void): void {
    this.closeHandler = callback;
  }

  open(
    name: string,
    role: string,
    pages: DialoguePage[],
    handler: ChoiceHandler,
    npcId?: NPCId,
  ): void {
    this.pages = pages;
    this.pageIndex = 0;
    this.choiceHandler = handler;
    this.openState = true;
    this.nameEl.textContent = name;
    const roleEl = this.root.querySelector('.npc-role') as HTMLElement;
    roleEl.textContent = role;
    this.setPortrait(npcId, name);
    this.root.classList.add('open');
    this.renderPage();
  }

  private setPortrait(npcId: NPCId | undefined, name: string): void {
    const token = ++this.portraitToken;
    this.card.classList.remove('has-portrait', 'portrait-missing');
    this.portrait.classList.remove('emote-bounce');
    if (!npcId) {
      this.portraitImg.onload = null;
      this.portraitImg.onerror = null;
      this.portraitImg.removeAttribute('src');
      return;
    }
    this.portraitImg.alt = `${name} · 水彩绘本立绘`;
    this.portraitImg.onerror = () => {
      if (token === this.portraitToken) this.card.classList.add('portrait-missing');
    };
    this.portraitImg.onload = () => {
      if (token === this.portraitToken) this.card.classList.remove('portrait-missing');
    };
    this.portraitImg.src = portraitUrl(npcId);
    this.card.classList.add('has-portrait');
  }

  private pulsePortrait(emote: string): void {
    if (!['happy', 'wave', 'surprise'].includes(emote)) return;
    this.portrait.dataset.mood = emote;
    this.portrait.classList.remove('emote-bounce');
    void this.portrait.offsetWidth;
    this.portrait.classList.add('emote-bounce');
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.typing = false;
    this.root.classList.remove('open');
    this.choicesEl.innerHTML = '';
    this.closeHandler?.();
  }

  get isOpen(): boolean {
    return this.openState;
  }

  private renderPage(): void {
    const page = this.pages[this.pageIndex];
    if (!page) {
      this.close();
      return;
    }
    this.shown = 0;
    this.typing = true;
    this.textEl.textContent = '';
    this.choicesEl.innerHTML = '';
    this.choicesEl.classList.remove('show');
    this.typeHint.classList.remove('hide');
    if (page.emote) this.pulsePortrait(page.emote);
  }

  private finishTyping(): void {
    const page = this.pages[this.pageIndex];
    if (!page) return;
    this.shown = page.text.length;
    this.textEl.textContent = page.text;
    this.typing = false;
    this.showChoices();
  }

  private showChoices(): void {
    const page = this.pages[this.pageIndex];
    if (!page) return;
    this.choicesEl.innerHTML = '';
    if (page.choices?.length) {
      for (const choice of page.choices) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'storybook-choice';
        button.textContent = choice.label;
        button.addEventListener('click', () => this.pick(choice));
        this.choicesEl.appendChild(button);
      }
    } else {
      const isLast = this.pageIndex >= this.pages.length - 1;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'storybook-choice';
      button.textContent = isLast ? '结束交谈' : '继续';
      button.addEventListener('click', () => this.advance());
      this.choicesEl.appendChild(button);
    }
    this.choicesEl.classList.add('show');
    this.typeHint.classList.add('hide');
  }

  private pick(choice: DialogueChoice): void {
    const handler = this.choiceHandler;
    this.close();
    if (choice.action && choice.action !== 'CLOSE') {
      handler?.(choice.action, choice.payload);
    } else if (!choice.action) {
      handler?.(undefined, undefined);
    }
  }

  update(dt: number): void {
    if (!this.openState) return;
    if (!this.typing) return;
    const page = this.pages[this.pageIndex];
    if (!page) return;
    const before = Math.floor(this.shown);
    this.shown = Math.min(page.text.length, this.shown + dt * 34);
    const after = Math.floor(this.shown);
    if (after !== before) {
      this.textEl.textContent = page.text.slice(0, after);
      if (after % 3 === 0) this.onType?.();
    }
    if (this.shown >= page.text.length) {
      this.textEl.textContent = page.text;
      this.typing = false;
      this.showChoices();
    }
  }

  advance(): void {
    if (!this.openState) return;
    if (this.typing) {
      this.finishTyping();
      return;
    }
    if (this.pages[this.pageIndex]?.choices?.length) return;
    this.pageIndex++;
    if (this.pageIndex >= this.pages.length) this.close();
    else this.renderPage();
  }

  updateBubbles(camera: THREE.Camera, entries: BubbleEntry[]): void {
    camera.updateMatrixWorld();
    this.activeIds.clear();
    const width = window.innerWidth;
    const height = window.innerHeight;
    for (const entry of entries) {
      this.activeIds.add(entry.id);
      let el = this.bubbles.get(entry.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `world-bubble ${entry.kind}`;
        this.bubbleLayer.appendChild(el);
        this.bubbles.set(entry.id, el);
      }
      this.tmp.set(entry.x, entry.y, entry.z).project(camera);
      if (this.tmp.z < -1 || this.tmp.z > 1) {
        el.classList.remove('visible');
        continue;
      }
      const x = (this.tmp.x * 0.5 + 0.5) * width;
      const y = (-this.tmp.y * 0.5 + 0.5) * height;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      el.textContent = entry.text;
      el.classList.toggle('emote', entry.kind === 'emote');
      el.classList.add('visible');
    }
    for (const [id, el] of this.bubbles) {
      if (!this.activeIds.has(id)) el.classList.remove('visible');
    }
  }
}
