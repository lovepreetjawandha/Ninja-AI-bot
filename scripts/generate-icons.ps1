Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path 'assets' | Out-Null

$size = 256
$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

# Clear transparent
$g.Clear([System.Drawing.Color]::Transparent)

# Background rounded rect
$rect = New-Object System.Drawing.Rectangle(12, 12, 232, 232)
$radius = 56
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc($rect.X, $rect.Y, $radius, $radius, 180, 90)
$path.AddArc($rect.Right - $radius, $rect.Y, $radius, $radius, 270, 90)
$path.AddArc($rect.Right - $radius, $rect.Bottom - $radius, $radius, $radius, 0, 90)
$path.AddArc($rect.X, $rect.Bottom - $radius, $radius, $radius, 90, 90)
$path.CloseFigure()

$bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 24, 25, 29))
$g.FillPath($bgBrush, $path)

# Border stroke
$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(70, 255, 255, 255), 4)
$g.DrawPath($borderPen, $path)

# Stylized N glyph
$nPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 244, 244, 245), 24)
$nPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$nPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$nPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

# Draw N: left stem, diagonal, right stem
$p1 = New-Object System.Drawing.Point(68, 188)
$p2 = New-Object System.Drawing.Point(68, 68)
$p3 = New-Object System.Drawing.Point(188, 188)
$p4 = New-Object System.Drawing.Point(188, 68)

$g.DrawLine($nPen, $p1, $p2)
$g.DrawLine($nPen, $p2, $p3)
$g.DrawLine($nPen, $p3, $p4)

$bmp.Save('assets\icon.png', [System.Drawing.Imaging.ImageFormat]::Png)

# Convert to ICO
$hIcon = $bmp.GetHicon()
$icon = [System.Drawing.Icon]::FromHandle($hIcon)
$fs = New-Object System.IO.FileStream('assets\icon.ico', [System.IO.FileMode]::Create)
$icon.Save($fs)
$fs.Close()
$icon.Dispose()
$bmp.Dispose()
$g.Dispose()

Write-Output 'Assets generated successfully'
