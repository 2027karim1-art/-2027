import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CollapsibleSection, collapseAllSections } from './CollapsibleSection';

describe('CollapsibleSection', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts collapsed by default and does not mount children until expanded', () => {
    render(
      <CollapsibleSection storageKey="test-stats" title="البطاقات والإحصائيات">
        <div data-testid="heavy-content">محتوى إحصائي</div>
      </CollapsibleSection>
    );

    const toggle = screen.getByRole('button', { name: /البطاقات والإحصائيات/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('heavy-content')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('heavy-content')).toBeTruthy();
    expect(window.localStorage.getItem('alndari:collapsible:test-stats')).toBe('1');
  });

  it('restores persisted open state from localStorage and collapses back cleanly', () => {
    window.localStorage.setItem('alndari:collapsible:persisted-chart', '1');

    render(
      <CollapsibleSection storageKey="persisted-chart" title="الرسوم البيانية">
        <div data-testid="chart-content">رسم بياني</div>
      </CollapsibleSection>
    );

    expect(screen.getByTestId('chart-content')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /الرسوم البيانية/ }));
    expect(screen.queryByTestId('chart-content')).toBeNull();
    expect(window.localStorage.getItem('alndari:collapsible:persisted-chart')).toBe('0');
  });

  it('collapses all mounted sections immediately when collapseAllSections is called', () => {
    window.localStorage.setItem('alndari:collapsible:global-a', '1');
    render(
      <CollapsibleSection storageKey="global-a" title="قسم أ">
        <div data-testid="content-a">محتوى أ</div>
      </CollapsibleSection>
    );

    expect(screen.getByTestId('content-a')).toBeTruthy();

    act(() => {
      collapseAllSections();
    });

    expect(screen.queryByTestId('content-a')).toBeNull();
    expect(window.localStorage.getItem('alndari:collapsible:global-a')).toBeNull();
  });
});
