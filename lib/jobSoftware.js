// "Which job software do you use?" on the sign-up form. Saved on the client
// record as jobSoftware ("ServiceM8", "None", "Other: <what they typed>")
// and shown in the founder's new sign-up emails. Optional: anything that
// isn't one of the listed options is ignored.
const JOB_SOFTWARE_OPTIONS = ['None', 'ServiceM8', 'Tradify', 'Fergus', 'Jobber', 'Other'];

// Returns the tidy value to save, or null if nothing (valid) was chosen.
function cleanJobSoftware(choice, otherText) {
  if (typeof choice !== 'string') return null;
  const picked = JOB_SOFTWARE_OPTIONS.find((o) => o.toLowerCase() === choice.trim().toLowerCase());
  if (!picked) return null;
  if (picked !== 'Other') return picked;
  const other = typeof otherText === 'string'
    ? otherText.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
    : '';
  return other ? `Other: ${other}` : 'Other';
}

// "Job software: ServiceM8" for the founder's sign-up emails, or
// "Job software: not given". Ends in a newline.
function jobSoftwareLine(jobSoftware) {
  return `Job software: ${jobSoftware || 'not given'}\n`;
}

module.exports = { JOB_SOFTWARE_OPTIONS, cleanJobSoftware, jobSoftwareLine };
