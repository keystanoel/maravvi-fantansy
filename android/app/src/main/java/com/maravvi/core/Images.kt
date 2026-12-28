package com.maravvi.core

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request

private val pictures = object : LruCache<String, ImageBitmap>(24 * 1024) { override fun sizeOf(k: String, v: ImageBitmap) = v.width * v.height * 4 / 1024 }

private suspend fun picture(url: String): ImageBitmap? = pictures.get(url) ?: withContext(Dispatchers.IO) {
    try {
        val bytes = Net.client.newCall(Request.Builder().url(url).build()).execute().use { r -> if (r.isSuccessful && r.body.contentLength() < 8_000_000) r.body.bytes() else null } ?: return@withContext null
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
        o.inSampleSize = generateSequence(1) { it * 2 }.first { maxOf(o.outWidth, o.outHeight) / it <= 1200 }
        o.inJustDecodeBounds = false
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)?.asImageBitmap()?.also { pictures.put(url, it) }
    } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
}

/** A picture from the internet, or [fallback] while it loads and when it can't. */
@Composable
fun WebImage(url: String?, modifier: Modifier = Modifier, scale: ContentScale = ContentScale.Fit, label: String? = null, fallback: @Composable () -> Unit = {}) {
    val ok = url != null && url.startsWith("https://")
    val img by produceState(if (ok) pictures.get(url) else null, url) { if (value == null && ok) value = picture(url) }
    img?.let { Image(it, label, modifier, contentScale = scale) } ?: fallback()
}
