# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Preserve native JavaScriptInterface methods exposed to the Trackable offline recovery page.
-keepclassmembers class com.diracai.trackable.** {
    @android.webkit.JavascriptInterface <methods>;
}
