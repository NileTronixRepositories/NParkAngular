import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EntranceLeaf, indexPricingTree } from '../../Domain/Pricing/pricing-tree';
import { PricingSchemeType } from '../../Domain/Pricing/pricing-scheme.models';
import { LanguageService } from '../../Services/i18n/language-service';
import { PricingTree } from './pricing-tree';

describe('PricingTree', () => {
  let fixture: ComponentFixture<PricingTree>;
  let lang: LanguageService;

  const catalog = indexPricingTree<EntranceLeaf>(
    {
      pricingSchemeType: PricingSchemeType.Entrance,
      categories: [
        {
          id: 'cat-civ',
          name: 'Civilian',
          children: [
            { id: 'leaf-civ-car', name: 'Passenger Car', salary: 20, pricingSchemeType: 1 },
            { id: 'leaf-civ-truck', name: 'Transport Vehicle', salary: 50, pricingSchemeType: 1 },
          ],
        },
        {
          id: 'cat-mil',
          name: 'Military',
          children: [
            { id: 'leaf-mil-car', name: 'Passenger Car', salary: 10, pricingSchemeType: 1 },
          ],
        },
      ],
      standaloneSchemes: [
        { id: 'leaf-vip', name: 'VIP', salary: 100, pricingSchemeType: 1 },
      ],
    },
    PricingSchemeType.Entrance,
  );

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PricingTree],
    }).compileComponents();

    lang = TestBed.inject(LanguageService);
    lang.set('en');
    fixture = TestBed.createComponent(PricingTree);
    fixture.componentRef.setInput('catalog', catalog);
    fixture.detectChanges();
  });

  it('renders expandable category headers with aria-expanded and standalone leaves directly (HPR-FE-T24/T26/T67)', () => {
    const selectedSpy = jasmine.createSpy('selected');
    fixture.componentInstance.selected.subscribe(selectedSpy);

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('button[aria-expanded]'),
    ) as HTMLButtonElement[];
    expect(headers.length).toBe(2);
    expect(headers[0].getAttribute('aria-expanded')).toBe('false');
    expect(headers[1].getAttribute('aria-expanded')).toBe('false');

    // Standalone leaf is immediately visible and selectable
    const standaloneBtn = fixture.nativeElement.querySelector('button[aria-pressed]') as HTMLButtonElement;
    expect(standaloneBtn.textContent).toContain('VIP');
    expect(standaloneBtn.textContent).toContain('100');

    // Clicking a category header expands children locally and never emits selection
    headers[0].click();
    fixture.detectChanges();
    expect(headers[0].getAttribute('aria-expanded')).toBe('true');
    expect(selectedSpy).not.toHaveBeenCalled();

    // Collapsing hides children again without emitting selection
    headers[0].click();
    fixture.detectChanges();
    expect(headers[0].getAttribute('aria-expanded')).toBe('false');
    expect(selectedSpy).not.toHaveBeenCalled();
  });

  it('resolves duplicate display names by distinct leaf ID and auto-expands preselected parent (HPR-FE-T27/T46)', () => {
    const selectedSpy = jasmine.createSpy('selected');
    fixture.componentInstance.selected.subscribe(selectedSpy);

    // Preselect Military -> Passenger Car
    fixture.componentRef.setInput('selectedId', 'leaf-mil-car');
    fixture.detectChanges();

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('button[aria-expanded]'),
    ) as HTMLButtonElement[];
    expect(headers[0].getAttribute('aria-expanded')).toBe('false');
    expect(headers[1].getAttribute('aria-expanded')).toBe('true');

    // Expand Civilian too so both "Passenger Car" leaves are rendered simultaneously
    headers[0].click();
    fixture.detectChanges();

    const leafButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[aria-pressed]'),
    ) as HTMLButtonElement[];
    const carButtons = leafButtons.filter((b) => b.textContent?.includes('Passenger Car'));
    expect(carButtons.length).toBe(2);
    expect(carButtons[0].getAttribute('aria-pressed')).toBe('false');
    expect(carButtons[1].getAttribute('aria-pressed')).toBe('true');

    carButtons[0].click();
    expect(selectedSpy).toHaveBeenCalledWith('leaf-civ-car');
  });

  it('auto-expands matching groups during local search and updates formatting on AR/EN switch (HPR-FE-T65/T66)', () => {
    fixture.componentRef.setInput('matches', new Set(['leaf-civ-truck']));
    fixture.detectChanges();

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('button[aria-expanded]'),
    ) as HTMLButtonElement[];
    expect(headers.length).toBe(1);
    expect(headers[0].getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('Transport Vehicle');
    expect(fixture.nativeElement.textContent).toContain('EGP');

    lang.set('ar');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('ج.م');
  });
});
