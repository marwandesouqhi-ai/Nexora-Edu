// Rules for what the public pages may show, shared by the app and the static pages.

const TEST_MARK = /[([]\s*(?:تجريبي|تجريبية|تجربة|test|demo)\s*[)\]]/i;

/** A test record: flagged as one, or its name carries a mark such as "(تجريبي)". Real words like "امتحانات تجريبية" do not count. */
export function isTestRecord(record) {
  if (!record) return false;
  if (record.isTest === true || record.isDemo === true || record.hidden === true) return true;
  return [record.title, record.linkedGroupName, record.displayName, record.teacherName].some(v => TEST_MARK.test(String(v || '')));
}

/** Common spelling slip in what teachers type: الانجليزية -> الإنجليزية. */
export const tidyArabic = value => String(value || '').replace(/انجليزي/g, 'إنجليزي').replace(/\s+/g, ' ').trim();
