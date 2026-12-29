package email

import (
	"context"
	"net"
	"testing"
	"time"
)

func TestSMTPHonorsCancellationWhileWaitingForGreeting(t *testing.T) {
	listener, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	if err := listener.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	host, port, err := net.SplitHostPort(listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	result := make(chan error, 1)
	go func() {
		result <- sendSMTP(ctx, host, port, nil, "from@example.invalid", "to@example.invalid", nil)
	}()

	// Keep the socket open without a greeting. A slow dial must not use up
	// the time allowed for cancellation or leave Accept waiting forever.
	conn, err := listener.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	cancel()
	select {
	case err := <-result:
		if err == nil {
			t.Fatal("stalled SMTP succeeded")
		}
	case <-time.After(time.Second):
		t.Fatal("SMTP ignored cancellation while waiting for the server greeting")
	}
}
