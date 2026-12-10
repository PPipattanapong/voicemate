#!/bin/sh
# ใช้ก่อน commit ทุกครั้ง: เปลี่ยนเลขเวอร์ชันในทุกไฟล์ ให้เบราว์เซอร์โหลดโค้ดใหม่แน่นอน
V=${1:-$(date +%Y%m%d%H%M)}
sed -i -E "s#(\./[a-z]+\.js)(\?v=[0-9]+)?'#\1?v=$V'#g" js/*.js
sed -i -E "s#(js/app\.js|css/style\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#g" index.html
sed -i -E "s#APP_VERSION = '[0-9]*'#APP_VERSION = '$V'#" js/app.js
echo "version $V"
