import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EntranceLeaf, indexPricingTree } from '../../../Domain/Pricing/pricing-tree';
import { PricingSchemeType } from '../../../Domain/Pricing/pricing-scheme.models';

import { IssueTicketBlockComponent } from './issue-ticket-block-component';

describe('IssueTicketBlockComponent', () => {
  let component: IssueTicketBlockComponent;
  let fixture: ComponentFixture<IssueTicketBlockComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IssueTicketBlockComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(IssueTicketBlockComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('t', (key: string) => key);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders the plate with its original spacing and automatic text direction', () => {
    const vehicleNumber = 'أ  ب ج 123';
    fixture.componentRef.setInput('lprVehicleNumber', vehicleNumber);
    fixture.detectChanges();

    const plate: HTMLElement = fixture.nativeElement.querySelector('bdi.header-identifier-value');
    expect(plate.textContent).toBe(vehicleNumber);
    expect(getComputedStyle(plate).whiteSpace).toBe('pre');
  });

  it('displays unambiguous Category / Leaf label and never selects category headers (HPR-FE-T24..T27)', () => {
    const catalog = indexPricingTree<EntranceLeaf>(
      {
        pricingSchemeType: PricingSchemeType.Entrance,
        categories: [
          {
            id: 'cat-civ',
            name: 'Civilian',
            children: [{ id: 'leaf-civ-car', name: 'Passenger Car', salary: 20, pricingSchemeType: 1 }],
          },
          {
            id: 'cat-mil',
            name: 'Military',
            children: [{ id: 'leaf-mil-car', name: 'Passenger Car', salary: 10, pricingSchemeType: 1 }],
          },
        ],
        standaloneSchemes: [{ id: 'leaf-vip', name: 'VIP', salary: 100, pricingSchemeType: 1 }],
      },
      PricingSchemeType.Entrance,
    );

    const emitted: string[] = [];
    component.selectedPricingSchemaIdChange.subscribe((id) => emitted.push(id));

    fixture.componentRef.setInput('operationalConfigStatus', 'Ready');
    fixture.componentRef.setInput('showPricingSchemas', true);
    fixture.componentRef.setInput('pricingCatalog', catalog);
    fixture.componentRef.setInput('selectedPricingSchemaId', 'leaf-mil-car');
    fixture.detectChanges();

    expect(component.selectedPricingLabel).toBe('Military / Passenger Car');
    expect(component.selectedTariffAmount).toBe(10);
    expect(fixture.nativeElement.textContent).toContain('Military / Passenger Car');

    // Category ID is rejected by onPricingSchemaChange
    component.onPricingSchemaChange('cat-civ');
    expect(emitted).toEqual([]);

    // Standalone leaf works normally
    component.onPricingSchemaChange('leaf-vip');
    expect(emitted).toEqual(['leaf-vip']);
  });
});
