# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ===== v1.3.0: R8 keep 규칙 (release minifyEnabled true) =====
# 주의: R8 은 Java/Kotlin 바이트코드만 축소한다. WebView 자산(www/*.js)은 그대로 노출되므로
#       JS minify/난독화와 QA 훅 제거는 별도 단계로 처리한다(진짜 방어는 서버 권위).
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keep class * implements com.getcapacitor.PluginCall { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.jinguni.stadiumnight.** { *; }
-keep class androidx.webkit.** { *; }
# v1.3.3: Android Credential Manager (Google 로그인)
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-dontwarn org.apache.cordova.**
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
