Add-Type -AssemblyName System.Drawing

function Write-CursorPng {
  param(
    [string]$OutPath,
    [scriptblock]$Draw
  )
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  & $Draw $g
  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

Write-CursorPng 'public/cursors/gauntlet.png' {
  param($g)
  $steel = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 110, 105, 96))
  $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 74, 70, 64))
  $light = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 138, 134, 128))
  $rivet = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 226, 177, 90))
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 16, 14, 12), 1)
  $gold = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 196, 165, 116), 1.2)

  $cuff = @(
    (New-Object Drawing.Point 11, 30),
    (New-Object Drawing.Point 9, 24),
    (New-Object Drawing.Point 12, 22),
    (New-Object Drawing.Point 20, 22),
    (New-Object Drawing.Point 23, 24),
    (New-Object Drawing.Point 21, 30)
  )
  $g.FillPolygon($dark, $cuff)
  $g.DrawPolygon($pen, $cuff)

  $palm = @(
    (New-Object Drawing.Point 10, 24),
    (New-Object Drawing.Point 9, 16),
    (New-Object Drawing.Point 12, 12),
    (New-Object Drawing.Point 20, 12),
    (New-Object Drawing.Point 23, 16),
    (New-Object Drawing.Point 22, 24)
  )
  $g.FillPolygon($steel, $palm)
  $g.DrawPolygon($pen, $palm)

  $thumb = @(
    (New-Object Drawing.Point 10, 18),
    (New-Object Drawing.Point 5, 15),
    (New-Object Drawing.Point 3, 16),
    (New-Object Drawing.Point 5, 20),
    (New-Object Drawing.Point 11, 21)
  )
  $g.FillPolygon($light, $thumb)
  $g.DrawPolygon($pen, $thumb)

  $idx = @(
    (New-Object Drawing.Point 12, 12),
    (New-Object Drawing.Point 9, 3),
    (New-Object Drawing.Point 10, 2),
    (New-Object Drawing.Point 14, 11)
  )
  $g.FillPolygon($light, $idx)
  $g.DrawPolygon($pen, $idx)

  $mid = @(
    (New-Object Drawing.Point 14, 12),
    (New-Object Drawing.Point 15, 5),
    (New-Object Drawing.Point 16, 4),
    (New-Object Drawing.Point 17, 12)
  )
  $g.FillPolygon($steel, $mid)
  $g.DrawPolygon($pen, $mid)

  $ring = @(
    (New-Object Drawing.Point 17, 12),
    (New-Object Drawing.Point 18, 6),
    (New-Object Drawing.Point 20, 6),
    (New-Object Drawing.Point 20, 13)
  )
  $g.FillPolygon($dark, $ring)
  $g.DrawPolygon($pen, $ring)

  $lit = @(
    (New-Object Drawing.Point 20, 13),
    (New-Object Drawing.Point 22, 8),
    (New-Object Drawing.Point 23, 8),
    (New-Object Drawing.Point 23, 14)
  )
  $g.FillPolygon($dark, $lit)
  $g.DrawPolygon($pen, $lit)

  $g.DrawLine($gold, 12, 13, 20, 13)
  $g.FillEllipse($rivet, 12, 14, 2, 2)
  $g.FillEllipse($rivet, 15, 13, 2, 2)
  $g.FillEllipse($rivet, 18, 14, 2, 2)
}

Write-CursorPng 'public/cursors/radiation.png' {
  param($g)
  $blade = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 196, 165, 116))
  $blade2 = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 168, 144, 96))
  $blade3 = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 138, 120, 80))
  $core = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 26, 22, 18))
  $halo = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(90, 26, 22, 18))
  $ring = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 226, 177, 90), 1.5)
  $dot = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 243, 236, 223))
  $cx = 16
  $cy = 16

  function Draw-Blade {
    param($gg, $brush, $angle)
    $state = $gg.Save()
    $gg.TranslateTransform($cx, $cy)
    $gg.RotateTransform($angle)
    # Keep tips inside a 32px tile (max radius ~8).
    $pts = @(
      (New-Object Drawing.Point 0, -2),
      (New-Object Drawing.Point 3, -8),
      (New-Object Drawing.Point -3, -8)
    )
    $gg.FillPolygon($brush, $pts)
    $gg.Restore($state)
  }

  $g.FillEllipse($halo, 7, 7, 18, 18)
  Draw-Blade $g $blade 0
  Draw-Blade $g $blade2 120
  Draw-Blade $g $blade3 240
  $g.FillEllipse($core, 13, 13, 6, 6)
  $g.DrawEllipse($ring, 13, 13, 6, 6)
  $g.FillEllipse($dot, 15, 15, 2, 2)
}

Write-Output 'ok'
Get-ChildItem public/cursors/*.png | ForEach-Object { "$($_.Name) $($_.Length)" }
