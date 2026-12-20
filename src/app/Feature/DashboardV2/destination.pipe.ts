import { inject, Pipe, PipeTransform } from '@angular/core';
import { DrillDown } from '../../Domain/DashboardV2/contracts';
import { DashboardService } from '../../Services/DashboardV2/dashboard.service';
import type { Action } from './presentation';

@Pipe({ name: 'destination' })
export class DestinationPipe implements PipeTransform {
  private readonly api = inject(DashboardService);
  transform(value: Action | DrillDown | null | undefined) {
    if (!value) return null;
    return 'target' in value
      ? this.api.destination(value.target, value.expected, value.expectedAmount)
      : this.api.destination(value);
  }
}
