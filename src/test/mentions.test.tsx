// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { applyMention, mentionAt, suggestPeople } from '../shared/mentions';
import { findMentions } from '../shared/inbox';
import { MentionTextarea } from '../renderer/components/Tasks/MentionTextarea';

const PEOPLE = ['Hanat Samatar', 'Gabriel S Santiago', 'Chris McKinney', 'Joshua Sanni', 'hanat samatar'];

describe('mentionAt', () => {
  it('finds the @ being typed, with spaces for full names', () => {
    expect(mentionAt('ping @Ha', 8)).toEqual({ start: 5, query: 'Ha' });
    expect(mentionAt('@Hanat Sa', 9)).toEqual({ start: 0, query: 'Hanat Sa' });
    expect(mentionAt('ping @', 6)).toEqual({ start: 5, query: '' });
  });
  it('ignores e-mail addresses, finished lines and stray @ signs', () => {
    expect(mentionAt('mail ana@con', 12)).toBeNull();
    expect(mentionAt('@Hanat\nnext', 11)).toBeNull();
    expect(mentionAt('@ Hanat', 7)).toBeNull();
    expect(mentionAt('@Hanat  two spaces', 18)).toBeNull();
    expect(mentionAt('no mention here', 15)).toBeNull();
  });
});

describe('suggestPeople', () => {
  it('ranks name starts, then word starts, then anywhere; each person once', () => {
    expect(suggestPeople(PEOPLE, 'ha')).toEqual(['Hanat Samatar']);
    // Equal matches are alphabetical; a name that only contains the letters comes last.
    expect(suggestPeople(PEOPLE, 's')).toEqual(['Gabriel S Santiago', 'Hanat Samatar', 'Joshua Sanni', 'Chris McKinney']);
    expect(suggestPeople(PEOPLE, 'kin')).toEqual(['Chris McKinney']);
    expect(suggestPeople(PEOPLE, '')).toEqual(['Chris McKinney', 'Gabriel S Santiago', 'Hanat Samatar', 'Joshua Sanni']);
    expect(suggestPeople(PEOPLE, 'zz')).toEqual([]);
  });
});

describe('applyMention', () => {
  it('writes the full name so the inbox can match it', () => {
    const text = 'please check @ha thanks';
    const r = applyMention(text, { start: 13, query: 'ha' }, 16, 'Hanat Samatar');
    expect(r.text).toBe('please check @Hanat Samatar thanks');
    expect(r.caret).toBe('please check @Hanat Samatar '.length);
    expect(findMentions(r.text, PEOPLE)).toEqual(['Hanat Samatar']);
  });
});

function Harness() {
  const [value, setValue] = useState('');
  return <MentionTextarea aria-label="Comment" value={value} onValueChange={setValue} people={PEOPLE} />;
}
const box = () => screen.getByRole('combobox', { name: 'Comment' }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text, selectionStart: text.length } });

describe('MentionTextarea', () => {
  afterEach(cleanup);

  it('suggests after @ and Enter picks the highlighted person', () => {
    render(<Harness />);
    type('cc @sa');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['GSGabriel S Santiago', 'HSHanat Samatar', 'JSJoshua Sanni']);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Hanat Samatar');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('cc @Hanat Samatar ');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a click picks too, and Escape closes the list without picking', () => {
    render(<Harness />);
    type('@chr');
    fireEvent.mouseDown(screen.getByRole('option', { name: /Chris McKinney/ }));
    expect(box().value).toBe('@Chris McKinney ');
    type('@Chris McKinney and @jo');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box().value).toBe('@Chris McKinney and @jo');
  });

  it('stays closed for e-mail addresses and unknown names', () => {
    render(<Harness />);
    type('write to ana@ha');
    expect(screen.queryByRole('listbox')).toBeNull();
    type('@zzz');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('splitMentions', () => {
  it('splits text into plain parts and the mentions the inbox would deliver', async () => {
    const { splitMentions } = await import('../shared/mentions');
    expect(splitMentions('ask @Hanat Samatar and mail ana@x.com @Chris McKinney.', PEOPLE)).toEqual([
      { text: 'ask ' }, { text: '@Hanat Samatar', mention: 'Hanat Samatar' }, { text: ' and mail ana@x.com ' }, { text: '@Chris McKinney', mention: 'Chris McKinney' }, { text: '.' },
    ]);
    expect(splitMentions('no names', PEOPLE)).toEqual([{ text: 'no names' }]);
  });
});
