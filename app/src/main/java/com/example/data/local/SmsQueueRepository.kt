package com.example.data.local

import kotlinx.coroutines.flow.Flow

class SmsQueueRepository(private val dao: SmsQueueDao) {
    val recentMessages: Flow<List<SmsQueueEntity>> = dao.observeRecent()
    val pendingCount: Flow<Int> = dao.observePendingCount()
    val sentCount: Flow<Int> = dao.observeSentCount()

    suspend fun enqueue(sender: String, body: String, smsTimestampSec: Long): Long {
        return dao.insert(
            SmsQueueEntity(
                sender = sender,
                body = body,
                smsTimestampSec = smsTimestampSec,
                status = QueueStatus.PENDING
            )
        )
    }

    suspend fun getPendingBatch(): List<SmsQueueEntity> = dao.getPendingBatch()

    suspend fun markResult(
        item: SmsQueueEntity,
        status: String,
        matchOutcome: String? = null,
        error: String? = null
    ) {
        dao.update(
            item.copy(
                status = status,
                matchOutcome = matchOutcome,
                attempts = item.attempts + 1,
                lastError = error,
                updatedAtMs = System.currentTimeMillis()
            )
        )
    }

    suspend fun clearCompleted() = dao.clearCompleted()
}
