import { ComponentFixture, TestBed } from '@angular/core/testing';

import { IssueTicketBlockComponent } from './issue-ticket-block-component';

describe('IssueTicketBlockComponent', () => {
  let component: IssueTicketBlockComponent;
  let fixture: ComponentFixture<IssueTicketBlockComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IssueTicketBlockComponent]
    })
    .compileComponents();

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
});
