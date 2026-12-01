/**
 * Titulok okna počas sprievodcu (živý test 30. 11. 2026: ostával titulok predošlej stránky „Dnes“).
 * Nastaví titulok a vráti obnovenie predošlého; ďalšia stránka si potom nastaví vlastný.
 */
export function scopeWindowTitle(target: { title: string }, title: string): () => void {
  const previous = target.title;
  target.title = title;
  return () => { if (target.title === title) target.title = previous; };
}
