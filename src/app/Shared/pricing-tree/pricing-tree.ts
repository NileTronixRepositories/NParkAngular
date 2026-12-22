import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { PricingCatalog, PricingLeaf, pricingLabel } from '../../Domain/Pricing/pricing-tree';
import { LanguageService } from '../../Services/i18n/language-service';
import { formatEgp, formatSubscriptionDuration } from '../../Services/Membership/membership-date.util';

@Component({
  selector: 'app-pricing-tree',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pricing-tree.html',
  styleUrl: './pricing-tree.css',
})
export class PricingTree {
  readonly catalog = input.required<PricingCatalog>();
  readonly selectedId = input<string | null>(null);
  readonly disabled = input(false);
  readonly addLabel = input('');
  readonly matches = input<ReadonlySet<string> | null>(null);
  readonly colorized = input(false);
  readonly selected = output<string>();
  readonly added = output<string>();
  private readonly language = inject(LanguageService);

  private static readonly TONE_COUNT = 10;

  readonly selectedParent = computed(() => this.catalog().parentById.get(this.selectedId() ?? ''));
  readonly collapsed = linkedSignal({
    source: this.selectedParent,
    computation: (parent, previous): Set<string> => {
      const ids = new Set<string>(previous?.value);
      if (parent) ids.delete(parent.id);
      return ids;
    },
  });

  private readonly toneById = computed(() => {
    const { categories, standaloneSchemes } = this.catalog();
    const tones = new Map<string, number>();
    let idx = 0;
    for (const group of categories) {
      for (const leaf of group.children) {
        tones.set(leaf.id, idx++ % PricingTree.TONE_COUNT);
      }
    }
    for (const leaf of standaloneSchemes) {
      tones.set(leaf.id, idx++ % PricingTree.TONE_COUNT);
    }
    return tones;
  });

  readonly view = computed(() => {
    const { categories, standaloneSchemes } = this.catalog();
    const matches = this.matches();
    const lang = this.language.current;
    const tones = this.toneById();
    const rows = (leaves: PricingLeaf[], parent?: string) => leaves
      .filter(leaf => !matches || matches.has(leaf.id))
      .map(leaf => ({
        id: leaf.id,
        name: leaf.name,
        label: pricingLabel(leaf.name, parent),
        tone: tones.get(leaf.id) ?? 0,
        amount: formatEgp('salary' in leaf ? leaf.salary : leaf.price, lang),
        duration: 'durationValue' in leaf ? formatSubscriptionDuration(leaf.durationType, leaf.durationValue, lang)
          : 'totalHours' in leaf ? formatSubscriptionDuration(2, leaf.totalHours, lang) : '',
      }));
    return {
      groups: categories.map(group => ({ ...group, rows: rows(group.children, group.name) }))
        .filter(group => group.rows.length),
      standalone: rows(standaloneSchemes),
    };
  });

  toggle(id: string): void {
    const ids = new Set(this.collapsed());
    if (!ids.delete(id)) ids.add(id);
    this.collapsed.set(ids);
  }
}
