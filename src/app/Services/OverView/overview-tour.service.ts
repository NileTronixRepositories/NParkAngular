import { Injectable, Injector, afterNextRender, effect, inject } from '@angular/core';
import Shepherd from 'shepherd.js';
import gsap from 'gsap';
import { LanguageService } from '../../Services/i18n/language-service';

type Placement = 'top' | 'bottom' | 'left' | 'right';

interface TourStepDefinition {
  id: string;
  titleAr: string;
  titleEn: string;
  textAr: string;
  textEn: string;
  attachTo: string;
  position: Placement;
}

@Injectable({ providedIn: 'root' })
export class OverviewTourService {
  private tour: any | null = null;

  private readonly lang = inject(LanguageService);
  private readonly injector = inject(Injector);

  constructor() {
    effect(
      () => {
        this.lang.currentSignal();

        if (this.tour?.isActive()) {
          const stepId = this.tour.getCurrentStep()?.id as string | undefined;
          this.tour.cancel();

          this.buildTour();
          this.startAfterRender(stepId);
        }
      },
      { injector: this.injector },
    );
  }

  private get isRTL(): boolean {
    return this.lang.isRTL();
  }

  private t(ar: string, en: string): string {
    return this.isRTL ? ar : en;
  }

  private prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  startTour(): void {
    if (this.tour?.isActive()) this.tour.cancel();
    this.buildTour();
    this.startAfterRender();
  }

  cancelTour(): void {
    if (this.tour?.isActive()) {
      this.tour.cancel();
    }
  }

  private startAfterRender(stepId?: string): void {
    afterNextRender(
      () => {
        queueMicrotask(() => {
          if (!this.tour) return;
          this.tour.start();
          if (stepId) {
            const exists = this.tour.steps?.some((s: any) => s.id === stepId);
            if (exists) this.tour.show(stepId);
          }
        });
      },
      { injector: this.injector },
    );
  }

  private isElementVisible(selector: string): boolean {
    if (typeof document === 'undefined') return false;
    const el = document.querySelector(selector) as HTMLElement | null;
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  private animateStepElement(step: any): void {
    if (this.prefersReducedMotion()) return;
    const el = step?.getElement?.() as HTMLElement | null;
    if (!el) return;

    const content = el.querySelector('.shepherd-content');
    const text = el.querySelector('.shepherd-text');
    const footer = el.querySelector('.shepherd-footer');

    if (content) {
      gsap.fromTo(
        content,
        { opacity: 0, scale: 0.93, y: 12 },
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: 0.32,
          ease: 'back.out(1.4)',
          clearProps: 'transform,opacity',
        },
      );
    }

    if (text) {
      gsap.fromTo(
        text,
        { opacity: 0, y: 6 },
        { opacity: 1, y: 0, duration: 0.24, delay: 0.06, ease: 'power2.out', clearProps: 'transform,opacity' },
      );
    }

    if (footer) {
      gsap.fromTo(
        footer,
        { opacity: 0, y: 4 },
        { opacity: 1, y: 0, duration: 0.22, delay: 0.1, ease: 'power2.out', clearProps: 'transform,opacity' },
      );
    }
  }

  private buildTour(): void {
    const stepClass = this.isRTL ? 'np-shepherd-step np-shepherd-rtl' : 'np-shepherd-step';

    this.tour = new Shepherd.Tour({
      useModalOverlay: true,
      keyboardNavigation: true,
      defaultStepOptions: {
        arrow: true,
        modalOverlayOpeningPadding: 8,
        modalOverlayOpeningRadius: 10,
        scrollTo: { behavior: 'smooth', block: 'center' },
        cancelIcon: { enabled: true },
        canClickTarget: false,
        classes: stepClass,
        when: {
          show: () => {
            this.animateStepElement(this.tour?.getCurrentStep());
          },
        },
        popperOptions: {
          strategy: 'fixed',
          modifiers: [
            {
              name: 'computeStyles',
              options: { gpuAcceleration: false },
            },
            {
              name: 'preventOverflow',
              options: { boundary: 'viewport', padding: 12 },
            },
            {
              name: 'flip',
              options: { padding: 12 },
            },
          ],
        },
      },
    } as any);

    const allSteps: TourStepDefinition[] = [
      {
        id: 'overview-search',
        titleAr: 'البحث السريع عن التذاكر',
        titleEn: 'Quick Ticket Search',
        textAr:
          'ابحث فورًا عن أي تذكرة برقم التذكرة أو رقم اللوحة أو الكارت، واضغط على النتيجة لعرض تفاصيلها.',
        textEn:
          'Search instantly for any ticket by ticket number, plate, or card, then click a result to view its details.',
        attachTo: '.header-search-main',
        position: 'bottom',
      },
      {
        id: 'overview-date-range',
        titleAr: 'اختيار الفترة الزمنية',
        titleEn: 'Date Range Filter',
        textAr:
          'اختر تاريخ البداية والنهاية ثم اضغط «عرض» لتحديث الإيرادات والحركة وأداء البوابات لهذه الفترة.',
        textEn:
          'Choose a start and end date and click Apply to refresh revenue, traffic, and gate performance for that period.',
        attachTo: '.dashboard-date-range',
        position: 'bottom',
      },
      {
        id: 'overview-kpis',
        titleAr: 'الملخص السريع',
        titleEn: 'Quick Summary',
        textAr:
          'أهم 4 أرقام في نظرة واحدة: إجمالي الإيرادات، السيارات الموجودة بالداخل الآن، حركة الدخول والخروج، والاشتراكات النشطة — اضغط على أي رقم تفاعلي لعرض القائمة التفصيلية.',
        textEn:
          'The 4 core numbers at a glance: Total Revenue, Vehicles Inside Now, Entry & Exit movement, and Active Subscriptions — click interactive items to drill down.',
        attachTo: '.overview-kpi-section',
        position: 'bottom',
      },
      {
        id: 'overview-financial',
        titleAr: 'مصادر الإيرادات',
        titleEn: 'Revenue Sources',
        textAr:
          'يوضح توزيع الإيرادات بين تذاكر الدخول، والغرامات، والاشتراكات مع بيان المبالغ المحصّلة والمعلّقة لكل مصدر.',
        textEn:
          'Shows how total revenue splits across entry tickets, fines, and subscriptions, with collected vs. pending amounts.',
        attachTo: '.overview-revenue-summary-section',
        position: 'bottom',
      },
      {
        id: 'overview-gates',
        titleAr: 'أداء البوابات',
        titleEn: 'Gate Performance',
        textAr:
          'تنقّل بين بوابات الدخول، بوابات الخروج، أو الكل لمتابعة التذاكر والمحصّل والمعلّق وأداء المحصّلين والمشرفين.',
        textEn:
          'Switch between Entry Gates, Exit Gates, or All to review tickets, collected/pending totals, collectors, and supervisors.',
        attachTo: '.gate-performance-card',
        position: 'top',
      },
      {
        id: 'overview-additional',
        titleAr: 'تفاصيل وإحصائيات إضافية',
        titleEn: 'Additional Details & Insights',
        textAr:
          'اضغط هنا في أي وقت لفتح التفاصيل الأعمق مثل تفاصيل تجديد الاشتراكات، مقارنة الزوار والمشتركين، مدة الوقوف، وأفضل الأداء.',
        textEn:
          'Click here anytime to expand deeper metrics including subscription renewals, walk-in vs. subscriber revenue, stay duration, and top performers.',
        attachTo: '.additional-metrics-panel',
        position: 'top',
      },
    ];

    const visibleSteps = allSteps.filter((step) => this.isElementVisible(step.attachTo));
    const stepsToUse = visibleSteps.length > 0 ? visibleSteps : allSteps;
    const totalSteps = stepsToUse.length;

    stepsToUse.forEach((step, index) => {
      const stepNum = index + 1;
      const isFirst = index === 0;
      const isLast = index === totalSteps - 1;

      const progress = `<span class="step-badge" dir="ltr">${stepNum}/${totalSteps}</span>`;
      const fullTitleAr = `<span class="step-title-text">${step.titleAr}</span> ${progress}`;
      const fullTitleEn = `<span class="step-title-text">${step.titleEn}</span> ${progress}`;

      this.addStep({
        id: step.id,
        title: this.t(fullTitleAr, fullTitleEn),
        text: this.t(step.textAr, step.textEn),
        attachTo: step.attachTo,
        position: step.position,
        isFirst,
        isLast,
      });
    });
  }

  private addStep(config: {
    id: string;
    title: string;
    text: string;
    attachTo: string;
    position: Placement;
    isFirst: boolean;
    isLast: boolean;
  }): void {
    const buttons: any[] = [];

    if (!config.isLast) {
      buttons.push({
        text: this.t('تخطي', 'Skip'),
        action: () => this.tour?.cancel(),
        classes: 'shepherd-button-skip',
      });
    }

    if (!config.isFirst) {
      const backText = this.isRTL
        ? `<i class="fa-solid fa-arrow-right"></i> السابق`
        : `<i class="fa-solid fa-arrow-left"></i> Previous`;

      buttons.push({
        text: backText,
        action: () => this.tour?.back(),
        classes: 'shepherd-button-secondary',
      });
    }

    if (config.isLast) {
      const finishText = this.isRTL
        ? `إنهاء <i class="fa-solid fa-check"></i>`
        : `Finish <i class="fa-solid fa-check"></i>`;
      buttons.push({
        text: finishText,
        action: () => this.tour?.complete(),
        classes: 'shepherd-button-finish',
      });
    } else {
      const nextText = this.isRTL
        ? `التالي <i class="fa-solid fa-arrow-left"></i>`
        : `Next <i class="fa-solid fa-arrow-right"></i>`;
      buttons.push({
        text: nextText,
        action: () => this.tour?.next(),
      });
    }

    this.tour?.addStep({
      id: config.id,
      title: config.title,
      text: config.text,
      attachTo: { element: config.attachTo, on: config.position },
      buttons,
    });
  }
}
