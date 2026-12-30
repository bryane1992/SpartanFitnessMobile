# Local development only. No network access, app secrets or clipboard reads.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Security
[System.Windows.Forms.Application]::EnableVisualStyles()

$folder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'GritOS'
$path = Join-Path $folder 'coach-test-key.dpapi'
$form = New-Object System.Windows.Forms.Form
$form.Text = 'GritOS - Save Anthropic key'
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MinimizeBox = $false
$form.MaximizeBox = $false
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$form.ClientSize = New-Object System.Drawing.Size(480, 232)
$form.AutoScaleMode = 'Dpi'

$label = New-Object System.Windows.Forms.Label
$label.SetBounds(20, 16, 440, 78)
$label.Text = "Paste the Anthropic API key for local Charlie tests.`r`n`r`nWindows will encrypt it for your user account outside the project. Live tests use Anthropic API credits."
$field = New-Object System.Windows.Forms.TextBox
$field.SetBounds(20, 99, 440, 28)
$field.UseSystemPasswordChar = $true
$field.MaxLength = 4096
$status = New-Object System.Windows.Forms.Label
$status.SetBounds(20, 134, 440, 38)
$status.Text = 'Click in the box above, then press Ctrl+V.'
$save = New-Object System.Windows.Forms.Button
$save.SetBounds(305, 180, 155, 34)
$save.Text = if (Test-Path -LiteralPath $path) { 'Replace local key' } else { 'Save locally' }
$cancel = New-Object System.Windows.Forms.Button
$cancel.SetBounds(194, 180, 100, 34)
$cancel.Text = 'Cancel'
$cancel.DialogResult = 'Cancel'
$form.AcceptButton = $save
$form.CancelButton = $cancel
$form.Controls.AddRange(@($label, $field, $status, $save, $cancel))
function Get-InputIssue([string]$value) {
  if (!$value) { return 'The box is empty. Paste the key here using Ctrl+V.' }
  if ($value -match '\*|\u2022|\u2026|\.{3}') { return 'This looks like a hidden key. Create a new key and copy it when first shown.' }
  if ($value -match '^sk-ant-(admin|oat|sid)') { return 'Use a standard API key, not an administrator or login token.' }
  if ($value -cnotmatch '^sk-ant-') { return 'Use the full Anthropic key starting with sk-ant- from the Claude Console.' }
  if ($value -match '[^\x21-\x7e]' -or $value.Length -lt 24) { return 'Paste the complete key on one line without spaces.' }
  return ''
}
$field.Add_TextChanged({
  $problem = Get-InputIssue $field.Text.Trim()
  $status.Text = if ($problem) { $problem } else { 'Ready to save. The live test will verify the key.' }
})
$form.Add_FormClosing({
  param($sender, $eventArgs)
  if ($sender.DialogResult -eq 'OK') {
    $problem = Get-InputIssue $field.Text.Trim()
    if ($problem) {
      $eventArgs.Cancel = $true
      $status.Text = $problem
      $field.SelectAll()
      $field.Focus() | Out-Null
    }
  }
})
$save.DialogResult = 'OK'
$form.Add_Shown({$form.Activate(); $field.Focus() | Out-Null})
try {
  if ($form.ShowDialog() -ne 'OK') { Write-Output 'Setup cancelled.'; exit 1 }
  if (Get-InputIssue $field.Text.Trim()) { throw 'Invalid input. Local key unchanged.' }
  $raw = [Text.Encoding]::UTF8.GetBytes($field.Text.Trim())
  $cipher = [Security.Cryptography.ProtectedData]::Protect($raw, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
  [IO.Directory]::CreateDirectory($folder) | Out-Null
  [IO.File]::WriteAllBytes($path, $cipher)
  Write-Output 'Saved the local Charlie test key for this Windows account.'
} finally {
  if ($raw) { [Array]::Clear($raw, 0, $raw.Length) }
  $field.Clear()
  $form.Dispose()
}
