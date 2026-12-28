package com.maravvi.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Every time in the apps is Malawi time, wherever the phone is. */
val MALAWI: ZoneId = ZoneId.of("Africa/Blantyre")

fun instant(iso: String): Instant = runCatching { Instant.parse(iso) }.getOrElse { runCatching { java.time.OffsetDateTime.parse(iso).toInstant() }.getOrDefault(Instant.EPOCH) }
fun millis(iso: String?): Long = if (iso == null) 0 else instant(iso).toEpochMilli()
fun fmt(iso: String, pattern: String): String = DateTimeFormatter.ofPattern(pattern, Locale.ENGLISH).format(instant(iso).atZone(MALAWI))
fun fmt(d: LocalDate, pattern: String): String = DateTimeFormatter.ofPattern(pattern, Locale.ENGLISH).format(d)
fun day(iso: String): LocalDate = instant(iso).atZone(MALAWI).toLocalDate()
fun today(): LocalDate = LocalDate.now(MALAWI)
fun hhmm(iso: String) = fmt(iso, "HH:mm")
fun plural(n: Int, one: String, many: String = one + "s") = "$n ${if (n == 1) one else many}"
fun ordinal(n: Int) = "$n" + when { n % 100 in 11..13 -> "th"; n % 10 == 1 -> "st"; n % 10 == 2 -> "nd"; n % 10 == 3 -> "rd"; else -> "th" }
fun f1(v: Double): String = String.format(Locale.ENGLISH, "%.1f", v)
fun f2(v: Double): String = String.format(Locale.ENGLISH, "%.2f", v)
/** 3.0 as "3", 2.5 as "2.5". */
fun num(v: Double): String = if (v == Math.rint(v)) v.toLong().toString() else String.format(Locale.ENGLISH, "%.2f", v).trimEnd('0').trimEnd('.')
