import { Component, OnInit, OnDestroy, Output, EventEmitter, ElementRef, ViewChild, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatDatepickerModule, MatCalendarCellClassFunction } from '@angular/material/datepicker';
import { provideNativeDateAdapter } from '@angular/material/core';
import { SpectralStateService } from '../../services/spectral-state.service';
import { MetricConfigService } from '../../services/metric-config.service';
import { TimeRange } from '../../models/spectral.models';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

@Component({
  selector: 'app-spectrum-header',
  standalone: true,
  imports: [
    CommonModule,
    MatDatepickerModule,
  ],
  templateUrl: './spectrum-header.component.html',
  styleUrls: ['./spectrum-header.component.scss'],
  providers: [provideNativeDateAdapter()]
})
export class SpectrumHeaderComponent implements OnInit, OnDestroy {
  @Output() onToggleSidebar = new EventEmitter<void>();
  @ViewChild('datePickerPopup') datePickerPopup?: ElementRef<HTMLElement>;
  @ViewChild('durationGroup') durationGroup?: ElementRef<HTMLElement>;
  
  signalType: 'velocity' | 'acceleration' = 'acceleration';
  selectedAxis: 'horiz' | 'vert' | 'axial' = 'vert';
  selectedParameters: string[] = ['rms'];
  currentTimeRange: TimeRange = '7d';
  showCustomDatePanel = false;
  customStartDate: Date | null = null;
  customEndDate: Date | null = null;
  customCalendarDate: Date = new Date();
  selectingEndDate = false;
  customDateError = '';
  readonly maxSelectableDate = new Date();
  readonly minSelectableDate = new Date(Date.now() - (90 * 24 * 60 * 60 * 1000));

  availableParams: { id: string; label: string; color: string }[] = [];
  timeRangeOptions: Exclude<TimeRange, 'custom'>[] = ['7d', '30d', '60d', '90d'];
  axisOptions = [
    { value: 'vert', label: 'Vertical' },
    { value: 'horiz', label: 'Horizontal' },
    { value: 'axial', label: 'Axial' }
  ];
  readonly dayHeaders = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  private readonly monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  signalOptions = [
    { value: 'acceleration', label: 'Acceleration' },
    { value: 'velocity', label: 'Velocity' }
  ];

  private destroy$ = new Subject<void>();

  constructor(
    private state: SpectralStateService,
    private metricConfig: MetricConfigService
  ) {}

  ngOnInit() {
    this.state.signalType$.pipe(takeUntil(this.destroy$)).subscribe(type => {
      this.signalType = type;
      this.updateAvailableParams();
    });

    this.state.selectedAxis$.pipe(takeUntil(this.destroy$)).subscribe(axis => {
      this.selectedAxis = axis;
    });

    this.state.selectedParameters$.pipe(takeUntil(this.destroy$)).subscribe(params => {
      this.selectedParameters = params;
    });

    this.state.timeRange$.pipe(takeUntil(this.destroy$)).subscribe(range => {
      this.currentTimeRange = range;
      this.showCustomDatePanel = range === 'custom';
    });

    this.state.customDateRange$.pipe(takeUntil(this.destroy$)).subscribe(range => {
      if (!range) return;
      this.customStartDate = new Date(range.startMs);
      this.customEndDate = new Date(range.endMs);
    });

    this.updateAvailableParams();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private updateAvailableParams() {
    this.availableParams = this.metricConfig.getAvailableParams(this.signalType);
  }

  onSignalTypeChange(newType: 'velocity' | 'acceleration') {
    if (newType === this.signalType) return;

    const cleanedParams = this.metricConfig.cleanupParamsOnSignalChange(newType, this.selectedParameters);
    this.state.selectedParameters$.next(cleanedParams);
    this.state.setSignalType(newType);
  }

  onAxisChange(newAxis: 'horiz' | 'vert' | 'axial') {
    if (newAxis === this.selectedAxis) return;
    this.state.setSelectedAxis(newAxis);
  }

  onParameterToggle(paramId: string) {
    this.state.toggleParameter(paramId);
  }

  onDurationChange(range: Exclude<TimeRange, 'custom'>) {
    if (range === this.currentTimeRange) return;
    this.showCustomDatePanel = false;
    this.customDateError = '';
    this.state.setTimeRange(range);
  }

  onCustomDurationClick(event?: MouseEvent) {
    if (event) {
      event.stopPropagation();
    }
    this.showCustomDatePanel = true;
    if (this.currentTimeRange !== 'custom') {
      this.currentTimeRange = 'custom';
    }
    if (!this.customStartDate && !this.customEndDate) {
      const end = new Date(this.maxSelectableDate);
      const start = new Date(end.getTime() - (7 * 24 * 60 * 60 * 1000));
      if (start < this.minSelectableDate) {
        this.customStartDate = new Date(this.minSelectableDate);
      } else {
        this.customStartDate = start;
      }
      this.customEndDate = end;
    }
    this.customCalendarDate = new Date(this.customStartDate || this.maxSelectableDate);
    this.selectingEndDate = !this.customEndDate;
    this.customDateError = '';
    this.logCalendarDebug();
  }

  onCalendarDateSelected(date: Date | null) {
    if (!date) return;
    const picked = this.normalizeDate(date);
    this.customCalendarDate = picked;
    this.logCalendarDebug();

    if (!this.customStartDate || (this.customStartDate && this.customEndDate) || !this.selectingEndDate) {
      this.customStartDate = picked;
      this.customEndDate = null;
      this.selectingEndDate = true;
      this.customDateError = '';
      return;
    }

    if (this.customStartDate && picked < this.customStartDate) {
      // Treat earlier click as a new start date.
      this.customStartDate = picked;
      this.customEndDate = null;
      this.selectingEndDate = true;
      this.customDateError = '';
      return;
    }

    const diffDays = this.dayDiffInclusive(this.customStartDate, picked);
    if (diffDays > 90) {
      this.customDateError = 'Date range cannot exceed 90 days.';
      return;
    }

    this.customEndDate = picked;
    this.selectingEndDate = false;
    this.customDateError = '';
  }

  applyCustomDateRange() {
    const startDate = this.customStartDate;
    const endDate = this.customEndDate;
    const validationError = this.validateCustomRange(startDate, endDate);
    this.customDateError = validationError;
    if (validationError || !startDate || !endDate) return;

    const [rangeStart, rangeEnd] = this.getOrderedRange(startDate, endDate);
    const startMs = new Date(rangeStart).setHours(0, 0, 0, 0);
    const endMs = new Date(rangeEnd).setHours(23, 59, 59, 999);
    this.state.setCustomDateRange({ startMs, endMs });
    this.state.setTimeRange('custom');
    this.showCustomDatePanel = false;
  }

  cancelCustomDateRange() {
    this.showCustomDatePanel = false;
    this.customDateError = '';
  }

  private validateCustomRange(startDate: Date | null, endDate: Date | null): string {
    if (!startDate || !endDate) {
      return 'Select both start and end dates.';
    }
    const [rangeStart, rangeEnd] = this.getOrderedRange(startDate, endDate);
    const startMs = new Date(rangeStart).setHours(0, 0, 0, 0);
    const endMs = new Date(rangeEnd).setHours(23, 59, 59, 999);
    const todayEndMs = new Date(this.maxSelectableDate).setHours(23, 59, 59, 999);
    const minStartMs = new Date(this.minSelectableDate).setHours(0, 0, 0, 0);
    if (startMs < minStartMs) {
      return 'Start date must be within the last 90 days.';
    }
    if (endMs > todayEndMs) {
      return 'End date cannot be in the future.';
    }
    const maxSpanMs = 90 * 24 * 60 * 60 * 1000;
    if ((endMs - startMs) > maxSpanMs) {
      return 'Date range cannot exceed 90 days.';
    }
    return '';
  }

  get selectedDayCount(): number | null {
    const startDate = this.customStartDate;
    const endDate = this.customEndDate;
    if (!startDate || !endDate) return null;
    const [rangeStart, rangeEnd] = this.getOrderedRange(startDate, endDate);
    return this.dayDiffInclusive(rangeStart, rangeEnd);
  }

  get customSelectionSummary(): string {
    if (!this.customStartDate) return 'Selected: --';
    if (!this.customEndDate) return `Selected: ${this.formatDateLabel(this.customStartDate)}`;
    return `Selected: ${this.formatDateLabel(this.customStartDate)} - ${this.formatDateLabel(this.customEndDate)}`;
  }

  get customSelectionHint(): string {
    return 'Click to select start date, then click again to select end date (max 90 days).';
  }

  get currentMonth(): number {
    return this.customCalendarDate.getMonth();
  }

  get currentYear(): number {
    return this.customCalendarDate.getFullYear();
  }

  get currentMonthLabel(): string {
    return this.monthLabels[this.currentMonth];
  }

  get leadingEmptyCells(): number[] {
    const firstDay = new Date(this.currentYear, this.currentMonth, 1).getDay(); // 0 = Sunday
    return new Array(firstDay).fill(0);
  }

  get daysInMonth(): Date[] {
    const year = this.currentYear;
    const month = this.currentMonth;
    const totalDays = new Date(year, month + 1, 0).getDate();
    const days: Date[] = [];
    for (let d = 1; d <= totalDays; d++) {
      days.push(new Date(year, month, d));
    }
    return days;
  }

  goToPrevMonth(): void {
    const next = new Date(this.currentYear, this.currentMonth - 1, 1);
    this.customCalendarDate = next;
    this.logCalendarDebug();
  }

  goToNextMonth(): void {
    const next = new Date(this.currentYear, this.currentMonth + 1, 1);
    this.customCalendarDate = next;
    this.logCalendarDebug();
  }

  onDateClick(date: Date): void {
    if (this.isDisabled(date)) return;
    this.onCalendarDateSelected(date);
  }

  isToday(date: Date): boolean {
    return this.isSameDate(this.normalizeDate(date), this.normalizeDate(new Date()));
  }

  isSelected(date: Date): boolean {
    if (!this.customStartDate) return false;
    if (this.customEndDate) {
      return this.isSameDate(date, this.customStartDate) || this.isSameDate(date, this.customEndDate);
    }
    return this.isSameDate(date, this.customStartDate);
  }

  isInRange(date: Date): boolean {
    if (!this.customStartDate || !this.customEndDate) return false;
    const [rangeStart, rangeEnd] = this.getOrderedRange(this.customStartDate, this.customEndDate);
    const normalized = this.normalizeDate(date);
    return normalized > rangeStart && normalized < rangeEnd;
  }

  isDisabled(date: Date): boolean {
    const normalized = this.normalizeDate(date);
    const minDate = this.normalizeDate(this.minSelectableDate);
    const maxDate = this.normalizeDate(this.maxSelectableDate);
    return normalized < minDate || normalized > maxDate;
  }

  private logCalendarDebug(): void {
    // Debug output to verify month layout
    console.log('Days in month:', this.daysInMonth.length, 'Leading empty:', this.leadingEmptyCells.length);
  }

  readonly calendarDateClass: MatCalendarCellClassFunction<Date> = (date: Date, view: 'month' | 'year' | 'multi-year') => {
    if (view !== 'month') return '';
    const d = this.normalizeDate(date);
    const today = this.normalizeDate(new Date());

    // Highlight today's date with orange
    if (this.isSameDate(d, today)) return 'custom-today';

    // If no date range is selected yet, only show today
    if (!this.customStartDate) return this.isSameDate(d, today) ? 'custom-today' : '';

    const [rangeStart, rangeEnd] = this.getOrderedRange(this.customStartDate, this.customEndDate || this.customStartDate);

    // Highlight range start (blue)
    if (this.isSameDate(d, rangeStart)) return 'custom-range-start';

    // Highlight range end (blue)
    if (this.customEndDate && this.isSameDate(d, rangeEnd)) return 'custom-range-end';

    // Highlight dates in middle of range (light blue)
    if (this.customEndDate && d > rangeStart && d < rangeEnd) return 'custom-range-middle';

    return '';
  };

  private normalizeDate(date: Date): Date {
    const normalized = new Date(date);
    normalized.setHours(0, 0, 0, 0);
    return normalized;
  }

  private dayDiffInclusive(start: Date, end: Date): number {
    const s = this.normalizeDate(start).getTime();
    const e = this.normalizeDate(end).getTime();
    return Math.floor((e - s) / (24 * 60 * 60 * 1000)) + 1;
  }

  private getOrderedRange(start: Date, end: Date): [Date, Date] {
    const normalizedStart = this.normalizeDate(start);
    const normalizedEnd = this.normalizeDate(end);
    return normalizedStart <= normalizedEnd
      ? [normalizedStart, normalizedEnd]
      : [normalizedEnd, normalizedStart];
  }

  private isSameDate(left: Date, right: Date): boolean {
    return left.getFullYear() === right.getFullYear()
      && left.getMonth() === right.getMonth()
      && left.getDate() === right.getDate();
  }

  private formatDateLabel(date: Date): string {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  getParameterColor(paramId: string): string {
    return this.metricConfig.getParameterColor(paramId);
  }

  isParameterSelected(paramId: string): boolean {
    return this.selectedParameters.includes(paramId);
  }

  onToggleSidebarClick() {
    this.onToggleSidebar.emit();
  }

  @HostListener('document:click', ['$event'])
  handleDocumentClick(event: MouseEvent): void {
    if (!this.showCustomDatePanel) return;
    const target = event.target as Node | null;
    const popupEl = this.datePickerPopup?.nativeElement;
    const durationEl = this.durationGroup?.nativeElement;

    const clickedInsidePopup = !!popupEl && !!target && popupEl.contains(target);
    const clickedInsideDuration = !!durationEl && !!target && durationEl.contains(target);

    if (!clickedInsidePopup && !clickedInsideDuration) {
      this.showCustomDatePanel = false;
    }
  }
}
