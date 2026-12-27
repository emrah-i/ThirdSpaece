import { attended, fullName, profileOf, registrationLabel, type Attendee } from '../shared/attendance';

export function csvText(rows: string[][]) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    // Keep spreadsheet applications from interpreting imported text as formulas.
    const text = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}

export async function exportAttendance(
  rows: Attendee[], format: 'csv' | 'xlsx', eventTitle: string, affiliation: (row: Attendee) => string,
) {
  const data = [
    ['Name', 'First name', 'Last name', 'Email', 'Company', 'Job title', 'Social links', 'Event affiliation',
      'Registration', 'Attendance', 'Luma check-in (UTC)', 'Manual attendance recorded (UTC)'],
    ...rows.map(row => {
      const guest = profileOf(row);
      return [
        fullName(guest), guest.firstName, guest.lastName, guest.email, guest.company, guest.jobTitle,
        guest.socials, affiliation(row), registrationLabel(row), attended(row) ? 'Attended' : 'Unconfirmed',
        row.luma_checked_in_at ?? '', row.manual_checked_in_at ?? '',
      ];
    }),
  ];
  const name = (eventTitle.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim().slice(0, 100) || 'Event') + ' attendance.' + format;
  if (format === 'xlsx') {
    const { default: writeExcelFile } = await import('write-excel-file/browser');
    await writeExcelFile(data.map((row, i) => row.map(value => ({
      value, type: String, ...(i === 0 && { fontWeight: 'bold' as const }),
    })))).toFile(name);
    return;
  }
  const url = URL.createObjectURL(new Blob([csvText(data)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
