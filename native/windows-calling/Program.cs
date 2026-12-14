using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Windows.ApplicationModel.Calls;
using Windows.Devices.Enumeration;

Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
try {
    var request = JsonSerializer.Deserialize<Request>(Console.ReadLine() ?? "", json)
        ?? throw new InvalidOperationException("Choose a calling action.");
    object result = await Execute(request).WaitAsync(TimeSpan.FromSeconds(40));
    Console.WriteLine(JsonSerializer.Serialize(new { ok = true, result }, json));
} catch (Exception e) {
    Console.WriteLine(JsonSerializer.Serialize(new { ok = false, error = e is UnauthorizedAccessException
        ? "Windows denied phone-line access. Check calling permissions or choose the system calling app." : e.Message }, json));
}

static async Task<List<PhoneLine>> Lines() {
    var store = await PhoneCallManager.RequestStoreAsync();
    var watcher = store.RequestLineWatcher();
    var ids = new HashSet<Guid>();
    var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    watcher.LineAdded += (_, e) => { lock (ids) ids.Add(e.LineId); };
    watcher.EnumerationCompleted += (_, _) => ready.TrySetResult();
    watcher.Stopped += (_, _) => ready.TrySetException(new InvalidOperationException("Phone-line discovery stopped."));
    watcher.Start();
    Guid[] snapshot;
    try {
        await ready.Task.WaitAsync(TimeSpan.FromSeconds(7));
        lock (ids) snapshot = ids.ToArray();
    } finally { watcher.Stop(); }
    var found = new List<PhoneLine>();
    foreach (var id in snapshot) {
        var line = await PhoneLine.FromIdAsync(id);
        if (line != null) found.Add(line);
    }
    return found;
}

static async Task<object> Execute(Request request) {
    var devices = await DeviceInformation.FindAllAsync(PhoneLineTransportDevice.GetDeviceSelector(PhoneLineTransport.Bluetooth));
    if (request.Action == "devices") return devices.Select(d => new { id = d.Id, name = d.Name }).ToArray();
    var selected = devices.FirstOrDefault(d => d.Id == request.Device)
        ?? throw new InvalidOperationException("Pair the phone in Windows Bluetooth settings and choose it again.");
    var transport = PhoneLineTransportDevice.FromId(selected.Id);
    if (request.Action == "connect") {
        if (await transport.RequestAccessAsync() != DeviceAccessStatus.Allowed)
            throw new UnauthorizedAccessException();
        if (!transport.IsRegistered()) transport.RegisterApp();
        if (!await transport.ConnectAsync()) throw new InvalidOperationException("Windows could not connect the phone audio. Check Bluetooth and retry.");
    }
    if (request.Action == "disconnect") {
        if (transport.IsRegistered()) transport.UnregisterApp();
        return new { disconnected = true };
    }
    var lines = (await Lines()).Where(line => line.TransportDeviceId == selected.Id).ToArray();
    if (request.Action is "connect" or "status") {
        var result = new List<object>();
        foreach (var line in lines) {
            var calls = await line.GetAllActivePhoneCallsAsync();
            result.Add(new { id = line.Id, name = line.DisplayName, canDial = line.CanDial,
                calls = calls.AllActivePhoneCalls.Select(call => new { id = call.CallId, state = call.Status.ToString(), audio = call.AudioDevice.ToString() }).ToArray() });
        }
        return result;
    }
    var chosen = lines.FirstOrDefault(line => line.Id.ToString() == request.Line)
        ?? throw new InvalidOperationException("The selected phone line is no longer available.");
    if (request.Action == "dial") {
        if (!chosen.CanDial || !Regex.IsMatch(request.Number ?? "", @"^\+?[0-9]{1,32}$")) throw new InvalidOperationException("Choose a dialable line and enter the phone number.");
        var dial = await chosen.DialWithResultAsync(request.Number, request.Number);
        if (dial.DialCallStatus.ToString() != "Succeeded") throw new InvalidOperationException("Windows call result: " + dial.DialCallStatus);
        return new { placed = true };
    }
    var call = (await chosen.GetAllActivePhoneCallsAsync()).AllActivePhoneCalls.FirstOrDefault(c => c.CallId == request.Call)
        ?? throw new InvalidOperationException("This call has ended.");
    var status = request.Action switch {
        "answer" => await call.AcceptIncomingAsync(),
        "end" => await call.EndAsync(),
        "pc-audio" => await call.ChangeAudioDeviceAsync(PhoneCallAudioDevice.LocalDevice),
        "phone-audio" => await call.ChangeAudioDeviceAsync(PhoneCallAudioDevice.RemoteDevice),
        _ => throw new InvalidOperationException("Unknown calling action.")
    };
    if (status.ToString() != "Succeeded") throw new InvalidOperationException("Windows call result: " + status);
    return new { applied = true };
}
record Request(string Action, string? Device, string? Line, string? Call, string? Number);
