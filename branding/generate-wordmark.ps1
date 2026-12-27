Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$family = [System.Drawing.FontFamily]::new('Segoe UI')
$format = [System.Drawing.StringFormat]::GenericTypographic

function Convert-WordmarkPath([string]$text) {
  $shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $shape.AddString($text, $family, [int][System.Drawing.FontStyle]::Bold, 128, [System.Drawing.PointF]::new(0, 0), $format)
  $bounds = $shape.GetBounds()
  $matrix = [System.Drawing.Drawing2D.Matrix]::new()
  $matrix.Translate(-$bounds.X, -$bounds.Y)
  $shape.Transform($matrix)
  $points = $shape.PathPoints
  $types = $shape.PathTypes
  $parts = [System.Collections.Generic.List[string]]::new()
  function Format-WordmarkPoint($point) {
    return $point.X.ToString('0.##', $culture) + ' ' + $point.Y.ToString('0.##', $culture)
  }
  for ($i = 0; $i -lt $points.Length; $i++) {
    $kind = $types[$i] -band 7
    if ($kind -eq 0) { $parts.Add('M' + (Format-WordmarkPoint $points[$i])) }
    elseif ($kind -eq 1) { $parts.Add('L' + (Format-WordmarkPoint $points[$i])) }
    elseif ($kind -eq 3) {
      $parts.Add('C' + (Format-WordmarkPoint $points[$i]) + ' ' + (Format-WordmarkPoint $points[$i+1]) + ' ' + (Format-WordmarkPoint $points[$i+2]))
      $i += 2
    }
    if (($types[$i] -band 128) -ne 0) { $parts.Add('Z') }
  }
  $result = @{ Path = ($parts -join ' '); Width = $bounds.Width; Height = $bounds.Height }
  $matrix.Dispose()
  $shape.Dispose()
  return $result
}

$nexora = Convert-WordmarkPath 'Nexora'
$edu = Convert-WordmarkPath 'Edu'
$gap = 34 # the space between the two words
$offset = ($nexora.Width + $gap).ToString('0.##', $culture)
$width = [Math]::Ceiling($nexora.Width + $gap + $edu.Width)
$height = [Math]::Ceiling([Math]::Max($nexora.Height, $edu.Height))
# both words stand on one line: the "d" is taller than the "N"
$nexoraY = ($height - $nexora.Height).ToString('0.##', $culture)
$eduY = ($height - $edu.Height).ToString('0.##', $culture)
$svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + $width + ' ' + $height + '" role="img" aria-label="Nexora Edu"><path fill="#2447D8" transform="translate(0 ' + $nexoraY + ')" d="' + $nexora.Path + '"/><path fill="#0A9F78" transform="translate(' + $offset + ' ' + $eduY + ')" d="' + $edu.Path + '"/></svg>'
[System.IO.File]::WriteAllText((Join-Path $PSScriptRoot 'nexora-wordmark.svg'), $svg, [System.Text.UTF8Encoding]::new($false))
$family.Dispose()
