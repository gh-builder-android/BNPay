package com.example.data.local

import androidx.room.Entity
import androidx.room.PrimaryKey

object QueueStatus {
    const val PENDING = "PENDING"
    const val SENT = "SENT"
    const val IGNORED = "IGNORED"
    const val FAILED = "FAILED"
}

@Entity(tableName = "sms_queue")
data class SmsQueueEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val sender: String,
    val body: String,
    val smsTimestampSec: Long,
    val status: String = QueueStatus.PENDING,
    val matchOutcome: String? = null,
    val attempts: Int = 0,
    val lastError: String? = null,
    val createdAtMs: Long = System.currentTimeMillis(),
    val updatedAtMs: Long = System.currentTimeMillis()
)
