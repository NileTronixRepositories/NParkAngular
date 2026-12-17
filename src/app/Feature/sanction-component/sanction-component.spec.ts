import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SanctionComponent } from './sanction-component';

describe('SanctionComponent', () => {
  let component: SanctionComponent;
  let fixture: ComponentFixture<SanctionComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers:[provideHttpClient(),provideHttpClientTesting()],
      imports: [SanctionComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SanctionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
