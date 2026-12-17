import { ToastServices } from '../../../Services/Toster/toast-services';
import { TicketsServices } from '../../../Services/Tickets/tickets-services';
import { I18N_DICT } from '../../../Services/i18n/i18n.tokens';
import { EXITGATE_I18N } from '../exitgate.i18n';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ExitGateDevicesBlockComponent } from './exit-gate-devices-block-component';

describe('ExitGateDevicesBlockComponent', () => {
  let component: ExitGateDevicesBlockComponent;
  let fixture: ComponentFixture<ExitGateDevicesBlockComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers:[{provide:TicketsServices,useValue:{}},{provide:ToastServices,useValue:{}},{provide:I18N_DICT,useValue:EXITGATE_I18N}],
      imports: [ExitGateDevicesBlockComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ExitGateDevicesBlockComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
